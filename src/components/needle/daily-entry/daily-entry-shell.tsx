'use client'

import * as React from 'react'
import dynamic from 'next/dynamic'
import { DailyEntryHeader } from './daily-entry-header'
import { DailyEntryTable } from './daily-entry-table'
import { scheduleSmartPreload } from '@/lib/performance/smart-preloader'

const loadTransferModal = () => import('./transfer-modal').then((m) => m.TransferModal)
const loadTransferDetailsModal = () =>
  import('./transfer-details-modal').then((m) => m.TransferDetailsModal)
const loadRequisitionModal = () => import('./requisition-modal').then((m) => m.RequisitionModal)
const loadConflictResolutionModal = () =>
  import('./conflict-resolution-modal').then((m) => m.ConflictResolutionModal)

const TransferModal = dynamic(loadTransferModal, { ssr: false })
const TransferDetailsModal = dynamic(loadTransferDetailsModal, { ssr: false })
const RequisitionModal = dynamic(loadRequisitionModal, { ssr: false })
const ConflictResolutionModal = dynamic(loadConflictResolutionModal, { ssr: false })
import {
  useDailyEntryRealtime,
  type RealtimeTransactionRecord,
  type RealtimeBnrRecord,
  type RealtimeSheetRecord,
} from './use-daily-entry-realtime'
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { useToast } from '@/components/ui/toast'
import {
  computeAvailableStockForDelivery,
  computePresentBalance,
} from '@/lib/stock/calculation'
import {
  saveCellDraftAndEnqueueOp,
  getSheetDraft,
  getPendingOperations,
  updateOperationsStatus,
  removeConfirmedOperations,
  markOperationConflict,
  resolveConflictEdit,
  discardConflictOperation,
  clearSyncedDraftIfClean,
  generateSheetKey,
  getCachedNeedleSheet,
  getCachedMasterMeta,
  saveAuthorizedMasterCatalogToCache,
  saveSheetSnapshotToCache,
  recoverStuckSyncingOps,
  reconcileTransferCacheInIndexedDB,
  saveOfflineStockHistoryToCache,
} from '@/lib/offline/daily-entry-db'
import {
  SYNC_BROADCAST_CHANNEL,
  broadcastDailyEntrySyncComplete,
  classifySyncError,
  computeRetryDelayMs,
  isOperationDueForAutoRetry,
  runWithSyncScopeLock,
} from '@/lib/offline/sync-reliability'
import {
  batchSyncDailyEntryAction,
  checkDailyEntryOperationStatusAction,
  getAuthorizedContextAction,
  getAuthorizedNeedleMasterCacheAction,
  getDailyEntrySheetAction,
  transferFloorStockAction,
  getOfflineStockHistorySyncAction,
  updateSheetRequisitionNoAction,
  updateRowRequisitionNoAction,
} from '@/app/actions/daily-entry'
import {
  getFloorTransfersForRowAction,
  editFloorTransferAction,
  deleteFloorTransferAction,
} from '@/app/actions/floor-transfers'
import { SaveStatusIndicator, type SaveStatus } from '@/components/needle/save-status-indicator'
import {
  clearUpdateBlocker,
  registerUpdateBlocker,
} from '@/lib/pwa/update-management/update-safety'
import { PERMISSIONS } from '@/lib/permissions/keys'
import type {
  CurrentUser,
  DailyEntryCategory,
  DailyEntryRowItem,
  Floor,
  FloorTransferDetail,
  PendingSyncOperation,
} from '@/types'
import { Database, RefreshCw } from 'lucide-react'

interface DailyEntryShellProps {
  defaultCategory: DailyEntryCategory
  initialAllowedCategories?: DailyEntryCategory[]
  initialFloors?: Floor[]
  initialAllActiveFloors?: Floor[]
  user: CurrentUser
}

export function DailyEntryShell({
  defaultCategory,
  initialAllowedCategories,
  initialFloors,
  initialAllActiveFloors,
  user,
}: DailyEntryShellProps) {
  const { toast } = useToast()

  // Form selections
  const [date, setDate] = React.useState<string>('')
  const [category, setCategory] = React.useState<DailyEntryCategory>(defaultCategory)
  const [floorId, setFloorId] = React.useState<string>(() => initialFloors?.[0]?.id || '')

  React.useEffect(() => {
    setCategory(defaultCategory)
  }, [defaultCategory])

  // Priority 1: Warm Daily Entry action modal chunks strictly during idle time on fast networks.
  // Never fetches transactions, modifies sync state, or touches IndexedDB.
  React.useEffect(() => {
    return scheduleSmartPreload([
      { key: 'de:requisition-modal', priority: 1, load: loadRequisitionModal },
      { key: 'de:transfer-modal', priority: 1, load: loadTransferModal },
      { key: 'de:transfer-details-modal', priority: 1, load: loadTransferDetailsModal },
      { key: 'de:conflict-modal', priority: 1, load: loadConflictResolutionModal },
    ])
  }, [])

  const handleCategoryChange = React.useCallback((newCat: DailyEntryCategory) => {
    setCategory(newCat)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      url.searchParams.set('category', newCat === 'RUNNING' ? 'REGULAR' : newCat)
      window.history.replaceState(null, '', url.pathname + url.search)
    }
  }, [])

  // Context data
  const [authorizedFloors, setAuthorizedFloors] = React.useState<Floor[]>(initialFloors || [])
  const [allowedCategories, setAllowedCategories] = React.useState<DailyEntryCategory[]>(
    initialAllowedCategories || [defaultCategory]
  )
  const [allActiveFloors, setAllActiveFloors] = React.useState<Floor[]>(
    initialAllActiveFloors ?? initialFloors ?? []
  )

  const authorizedFloorsRef = React.useRef<Floor[]>([])
  const allowedCategoriesRef = React.useRef<DailyEntryCategory[]>([])

  React.useEffect(() => {
    authorizedFloorsRef.current = authorizedFloors
  }, [authorizedFloors])

  React.useEffect(() => {
    allowedCategoriesRef.current = allowedCategories
  }, [allowedCategories])

  // Offline Ready state (Section 8)

  // Sheet data
  const [rows, setRows] = React.useState<DailyEntryRowItem[]>([])
  const [offlineNoCache, setOfflineNoCache] = React.useState<boolean>(false)
  const [coverageIncomplete, setCoverageIncomplete] = React.useState<boolean>(false)
  const [coverageError, setCoverageError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [dbReady, setDbReady] = React.useState(true)
  const [searchTerm, setSearchTerm] = React.useState('')
  const [sheetReqNo, setSheetReqNo] = React.useState<string | null>(null)
  const [requisitionPrompt, setRequisitionPrompt] = React.useState<{ item: DailyEntryRowItem; value: number } | null>(null)
  const [manualReqModalOpen, setManualReqModalOpen] = React.useState(false)
  const [editingRowReqNo, setEditingRowReqNo] = React.useState<DailyEntryRowItem | null>(null)

  // Save & Sync state
  const [saveStatus, setSaveStatus] = React.useState<SaveStatus>('idle')
  const [lastSavedAt, setLastSavedAt] = React.useState<Date | null>(null)
  const [saveError, setSaveError] = React.useState<string | null>(null)
  const [pendingCount, setPendingCount] = React.useState<number>(0)
  const [conflictCount, setConflictCount] = React.useState<number>(0)
  const [conflictModalOpen, setConflictModalOpen] = React.useState<boolean>(false)
  const [conflictList, setConflictList] = React.useState<PendingSyncOperation[]>([])

  const isSyncingRef = React.useRef(false)
  const syncDebounceTimer = React.useRef<NodeJS.Timeout | null>(null)

  // Current sheet context key
  const currentSheetKey = React.useMemo(() => {
    if (!user?.profile?.id || !date || !floorId || !category) return ''
    return generateSheetKey(user.profile.id, date, floorId, category)
  }, [user?.profile?.id, date, floorId, category])

  // Current refs for stable callbacks
  const rowsRef = React.useRef(rows)
  rowsRef.current = rows
  const sheetReqNoRef = React.useRef(sheetReqNo)
  sheetReqNoRef.current = sheetReqNo
  const lastSavedAtRef = React.useRef<Date | null>(null)
  React.useEffect(() => {
    lastSavedAtRef.current = lastSavedAt
  }, [lastSavedAt])

  // Clear lastSavedAt and reset status when sheet context changes so previous sheet's Saved state does not bleed over
  React.useEffect(() => {
    setLastSavedAt(null)
    setSaveStatus('idle')
  }, [currentSheetKey])

  // Scroll tracking for floating status indicator (following Needle Master page, Image 4)
  const [isScrolled, setIsScrolled] = React.useState(false)

  React.useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 60)
    }

    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  // Connectivity tracking
  const [isOnline, setIsOnline] = React.useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  )

  // Transfer modals
  const [transferItem, setTransferItem] = React.useState<DailyEntryRowItem | null>(null)
  const [transferDetailsItem, setTransferDetailsItem] = React.useState<DailyEntryRowItem | null>(null)
  const [transferDetailsList, setTransferDetailsList] = React.useState<FloorTransferDetail[]>([])
  const [transferDetailsLoading, setTransferDetailsLoading] = React.useState(false)
  const [transferDetailsError, setTransferDetailsError] = React.useState<string | null>(null)
  const transferDetailsItemRef = React.useRef<DailyEntryRowItem | null>(null)
  transferDetailsItemRef.current = transferDetailsItem

  const canEditTransfer = React.useMemo(
    () => Boolean(user?.isSiteAdmin || user?.permissions?.includes(PERMISSIONS.FLOOR_TRANSFER.EDIT)),
    [user]
  )
  const canDeleteTransfer = React.useMemo(
    () => Boolean(user?.isSiteAdmin || user?.permissions?.includes(PERMISSIONS.FLOOR_TRANSFER.DELETE)),
    [user]
  )

  // 1. Initial load of authorized floors & categories
  React.useEffect(() => {
    let isMounted = true
    async function initContext() {
      // 1. Immediate local cache fallback if available
      try {
        const cachedMeta = await getCachedMasterMeta(user?.profile?.id)
        if (isMounted && cachedMeta && cachedMeta.floors && cachedMeta.floors.length > 0) {
          if (!initialFloors || initialFloors.length === 0) {
            setAuthorizedFloors(cachedMeta.floors)
            setAllActiveFloors(cachedMeta.all_active_floors || cachedMeta.floors)
            setFloorId((prev) => prev || cachedMeta.floors[0].id)
          }
          if (!initialAllowedCategories || initialAllowedCategories.length === 0) {
            setAllowedCategories(cachedMeta.allowed_categories || [])
            if (
              cachedMeta.allowed_categories &&
              cachedMeta.allowed_categories.length > 0 &&
              !cachedMeta.allowed_categories.includes(defaultCategory)
            ) {
              setCategory(cachedMeta.allowed_categories[0])
            }
          }
        }
      } catch {}

      // 2. Fetch fresh context online if network is available and SSR did not supply complete context
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return
      }

      const hasCompleteSsrContext =
        Array.isArray(initialFloors) &&
        Array.isArray(initialAllowedCategories) &&
        Array.isArray(initialAllActiveFloors)

      if (hasCompleteSsrContext) {
        // Sync state from authoritative SSR props (handles account/context updates cleanly)
        setAuthorizedFloors(initialFloors)
        setAllowedCategories(initialAllowedCategories)
        setAllActiveFloors(initialAllActiveFloors)
        if (initialFloors.length > 0) {
          setFloorId((prev) =>
            prev && initialFloors.some((f) => f.id === prev) ? prev : initialFloors[0].id
          )
        }
        if (initialAllowedCategories.length > 0) {
          setCategory((prev) =>
            initialAllowedCategories.includes(prev) ? prev : initialAllowedCategories[0]
          )
        }

        // Preserve existing background needle master catalog synchronization behavior unchanged
        getAuthorizedNeedleMasterCacheAction()
          .then((masterRes) => {
            if (masterRes.success && masterRes.data) {
              saveAuthorizedMasterCatalogToCache(masterRes.data).catch(() => {})
            }
          })
          .catch(() => {})
        return
      }

      try {
        const res = await getAuthorizedContextAction()
        if (!isMounted) return
        if (res.success && res.data) {
          const ctxData = res.data
          setAuthorizedFloors(ctxData.floors)
          setAllowedCategories(ctxData.allowedCategories)
          setAllActiveFloors(ctxData.allActiveFloors)

          // Auto-select first authorized floor
          if (ctxData.floors.length > 0) {
            setFloorId((prev) => prev || ctxData.floors[0].id)
          }

          // Ensure selected category is permitted
          if (ctxData.allowedCategories.length > 0) {
            setCategory((prev) => {
              if (ctxData.allowedCategories.includes(prev)) return prev
              return ctxData.allowedCategories[0]
            })
          }

          // In background, populate the broader authorized master catalog cache and 1-month stock history
          getAuthorizedNeedleMasterCacheAction()
            .then((masterRes) => {
              if (masterRes.success && masterRes.data) {
                saveAuthorizedMasterCatalogToCache(masterRes.data).catch(() => {})
              }
            })
            .catch(() => {})


        } else {
          setAuthorizedFloors((prev) => {
            if (prev.length === 0) {
              toast(res.error || 'Failed to load user permissions.', 'error')
            }
            return prev
          })
        }
      } catch (err: any) {
        if (!isMounted) return
        setAuthorizedFloors((prev) => {
          if (prev.length === 0) {
            toast(err.message || 'Error loading permissions.', 'error')
          }
          return prev
        })
      }
    }
    initContext()
    return () => {
      isMounted = false
    }
  }, [defaultCategory, toast, user?.profile?.id, initialFloors, initialAllowedCategories, initialAllActiveFloors])

  // Helper to refresh queue counts
  const refreshQueueCounts = React.useCallback(async () => {
    if (!currentSheetKey) return
    try {
      const ops = await getPendingOperations(currentSheetKey)
      const pending = ops.filter(
        (o: PendingSyncOperation) =>
          o.status === 'pending' ||
          o.status === 'syncing' ||
          o.status === 'uncertain' ||
          o.status === 'failed'
      )
      const uncertain = ops.filter((o: PendingSyncOperation) => o.status === 'uncertain')
      const conflicts = ops.filter((o: PendingSyncOperation) => o.status === 'conflict')
      const failed = ops.filter((o: PendingSyncOperation) => o.status === 'failed')
      setPendingCount(pending.length)
      setConflictCount(conflicts.length)
      setConflictList(conflicts)
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSaveStatus('offline')
      } else if (conflicts.length > 0) {
        setSaveStatus('conflict')
      } else if (uncertain.length > 0) {
        setSaveStatus('uncertain')
      } else if (failed.length > 0) {
        setSaveStatus('error')
      } else if (pending.length > 0) {
        setSaveStatus('syncing')
      } else {
        setSaveStatus(lastSavedAtRef.current ? 'saved' : 'idle')
      }
    } catch {}
  }, [currentSheetKey])

  // Inform Phase 15 PWA update safety guard when Daily Entry has pending or active work
  React.useEffect(() => {
    const hasBusyWork =
      pendingCount > 0 ||
      conflictCount > 0 ||
      saveStatus === 'syncing' ||
      saveStatus === 'saving' ||
      saveStatus === 'uncertain' ||
      saveStatus === 'error' ||
      saveStatus === 'conflict'

    if (hasBusyWork) {
      registerUpdateBlocker(
        'daily-entry-shell',
        saveStatus === 'syncing' || saveStatus === 'saving'
          ? 'Daily Entry changes are currently saving or syncing.'
          : 'Daily Entry has unsynchronized changes requiring attention.'
      )
    } else {
      clearUpdateBlocker('daily-entry-shell')
    }
  }, [pendingCount, conflictCount, saveStatus])

  React.useEffect(() => {
    return () => {
      clearUpdateBlocker('daily-entry-shell')
    }
  }, [])

  // Drain pending sync queue to Supabase with multi-tab lock, uncertain receipt verification & backoff
  const drainPendingQueue = React.useCallback(
    async (options?: { force?: boolean }) => {
      if (!currentSheetKey || !user?.profile?.id || isSyncingRef.current) return
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSaveStatus('offline')
        return
      }

      const force = Boolean(options?.force)

      await runWithSyncScopeLock(currentSheetKey, async () => {
        if (isSyncingRef.current) return
        try {
          let ops = await getPendingOperations(currentSheetKey)
          // Since we hold the exclusive cross-tab scope lock and are not actively syncing
          // in this runtime, any 'syncing' op is orphaned from a crashed/reloaded attempt
          // and must transition to 'uncertain' for receipt verification before replay.
          const orphanedSyncingIds = ops
            .filter((o: PendingSyncOperation) => o.status === 'syncing')
            .map((o: PendingSyncOperation) => o.id)
          if (orphanedSyncingIds.length > 0) {
            await updateOperationsStatus(
              orphanedSyncingIds,
              'uncertain',
              'Recovering interrupted synchronization',
              { failureKind: 'uncertain', nextRetryAt: Date.now() }
            )
            ops = await getPendingOperations(currentSheetKey)
          }

          const nowMs = Date.now()
          const dueOps = ops.filter(
            (o: PendingSyncOperation) =>
              o.status === 'pending' ||
              ((o.status === 'uncertain' || o.status === 'failed') &&
                (force || isOperationDueForAutoRetry(o, nowMs)))
          )

          if (dueOps.length === 0) {
            const remainingConflicts = ops.filter(
              (o: PendingSyncOperation) => o.status === 'conflict'
            )
            const remainingUncertain = ops.filter(
              (o: PendingSyncOperation) => o.status === 'uncertain'
            )
            const remainingFailed = ops.filter(
              (o: PendingSyncOperation) => o.status === 'failed'
            )
            const remainingPending = ops.filter(
              (o: PendingSyncOperation) => o.status === 'pending' || o.status === 'syncing'
            )
            setConflictCount(remainingConflicts.length)
            setPendingCount(
              remainingUncertain.length + remainingFailed.length + remainingPending.length
            )
            if (remainingConflicts.length > 0) {
              setSaveStatus('conflict')
            } else if (remainingUncertain.length > 0) {
              setSaveStatus('uncertain')
            } else if (remainingFailed.length > 0) {
              setSaveStatus('error')
            } else if (remainingPending.length > 0) {
              setSaveStatus('syncing')
            } else {
              setPendingCount(0)
              setSaveStatus(lastSavedAtRef.current ? 'saved' : 'idle')
              await clearSyncedDraftIfClean(currentSheetKey)
            }
            return
          }

          isSyncingRef.current = true
          setSaveStatus('syncing')
          setPendingCount(
            ops.filter((o: PendingSyncOperation) => o.status !== 'conflict').length
          )

          // Step 1: Resolve any 'uncertain' operations against server durable receipts BEFORE replay
          const uncertainOps = dueOps.filter(
            (o: PendingSyncOperation) => o.status === 'uncertain'
          )
          if (uncertainOps.length > 0) {
            try {
              const statusRes = await checkDailyEntryOperationStatusAction({
                date,
                floorId,
                category,
                operationIds: uncertainOps.map((o) => o.client_operation_id),
              })

              if (!statusRes.success || !statusRes.data) {
                const classified = classifySyncError(
                  statusRes.error || 'Unable to verify uncertain saves.'
                )
                const delay = computeRetryDelayMs(
                  (uncertainOps[0]?.retry_count || 0) + 1,
                  classified.kind
                )
                await updateOperationsStatus(
                  uncertainOps.map((o) => o.id),
                  classified.statusForQueue === 'conflict'
                    ? 'failed'
                    : classified.statusForQueue,
                  classified.message,
                  {
                    failureKind: classified.kind,
                    nextRetryAt: delay ? Date.now() + delay : null,
                  }
                )
                setSaveStatus(
                  classified.statusForQueue === 'uncertain' ? 'uncertain' : 'error'
                )
                setSaveError(classified.message)
                return
              }

              const committedSet = new Set(statusRes.data.committedOperationIds)
              const alreadyCommittedIds = uncertainOps
                .filter((o) => committedSet.has(o.client_operation_id))
                .map((o) => o.id)
              const notCommittedIds = uncertainOps
                .filter((o) => !committedSet.has(o.client_operation_id))
                .map((o) => o.id)

              if (alreadyCommittedIds.length > 0) {
                await removeConfirmedOperations(alreadyCommittedIds)
              }
              if (notCommittedIds.length > 0) {
                await updateOperationsStatus(notCommittedIds, 'pending')
              }
            } catch (verifyErr: unknown) {
              const classified = classifySyncError(verifyErr, {
                isNetworkException: true,
              })
              const delay = computeRetryDelayMs(
                (uncertainOps[0]?.retry_count || 0) + 1,
                classified.kind
              )
              await updateOperationsStatus(
                uncertainOps.map((o) => o.id),
                'uncertain',
                classified.message,
                {
                  failureKind: classified.kind,
                  nextRetryAt: delay ? Date.now() + delay : null,
                }
              )
              setSaveStatus('uncertain')
              setSaveError(classified.message)
              return
            }
          }

          // Re-read pending ops after uncertain reconciliation
          const freshOps = await getPendingOperations(currentSheetKey)
          const opsToUpload = freshOps.filter(
            (o: PendingSyncOperation) =>
              o.status === 'pending' ||
              (o.status === 'failed' && (force || isOperationDueForAutoRetry(o, Date.now())))
          )

          if (opsToUpload.length === 0) {
            await refreshQueueCounts()
            await clearSyncedDraftIfClean(currentSheetKey)
            if ((await getPendingOperations(currentSheetKey)).length === 0) {
              setLastSavedAt(new Date())
              setSaveStatus('saved')
              setSaveError(null)
              loadSheetDataRef.current().catch(() => {})
            }
            return
          }

          const opIds = opsToUpload.map((o: PendingSyncOperation) => o.id)
          await updateOperationsStatus(opIds, 'syncing')

          try {
            const res = await batchSyncDailyEntryAction({
              date,
              floorId,
              category,
              operations: opsToUpload.map((o: PendingSyncOperation) => ({
                id: o.id,
                client_operation_id: o.client_operation_id,
                needle_item_id: o.needle_item_id,
                field: o.field,
                value: o.value,
                req_no: o.req_no,
              })),
            })

            if (res.success && res.data) {
              const confirmedIds: string[] = []
              for (const r of res.data.results) {
                if (r.success) {
                  confirmedIds.push(r.id)
                } else if (r.isConflict) {
                  await markOperationConflict(
                    r.id,
                    r.error || 'Stock conflict detected.',
                    r.availableStock
                  )
                } else {
                  const matchedOp = opsToUpload.find((o) => o.id === r.id)
                  const classified = classifySyncError(r.error || 'Operation failed')
                  const delay = computeRetryDelayMs(
                    (matchedOp?.retry_count || 0) + 1,
                    classified.kind
                  )
                  await updateOperationsStatus(
                    [r.id],
                    classified.statusForQueue === 'conflict'
                      ? 'failed'
                      : classified.statusForQueue,
                    classified.message,
                    {
                      failureKind: classified.kind,
                      nextRetryAt: delay ? Date.now() + delay : null,
                    }
                  )
                }
              }

              if (confirmedIds.length > 0) {
                await removeConfirmedOperations(confirmedIds)
              }

              if (res.data.requisitionNo) {
                setSheetReqNo(res.data.requisitionNo)
              }

              if (res.data.rows && res.data.rows.length > 0) {
                let updatedRows = res.data.rows
                try {
                  const remainingOps = await getPendingOperations(currentSheetKey)
                  const activeOpMap = new Map<string, number>()
                  for (const op of remainingOps) {
                    if (
                      op.status === 'pending' ||
                      op.status === 'uncertain' ||
                      op.status === 'failed' ||
                      op.status === 'conflict'
                    ) {
                      activeOpMap.set(`${op.needle_item_id}-${op.field}`, op.value)
                    }
                  }
                  if (activeOpMap.size > 0) {
                    updatedRows = updatedRows.map((r) => {
                      const dvldKey = `${r.needle_item_id}-delivery`
                      const rcvdKey = `${r.needle_item_id}-received`
                      const bnrKey = `${r.needle_item_id}-bnr`
                      const dvld = activeOpMap.has(dvldKey) ? activeOpMap.get(dvldKey)! : r.delivery
                      const rcvd = activeOpMap.has(rcvdKey) ? activeOpMap.get(rcvdKey)! : r.received
                      const bnr = activeOpMap.has(bnrKey) ? activeOpMap.get(bnrKey)! : r.bnr
                      const present = computePresentBalance({
                        previous: r.previous,
                        received: rcvd,
                        delivery: dvld,
                        transfer_in: r.transfer_in,
                        transfer_out: r.transfer_out,
                        adjustment: r.adjustment,
                      })
                      return { ...r, delivery: dvld, received: rcvd, bnr, present }
                    })
                  }
                } catch {}

                setRows(updatedRows)
                saveSheetSnapshotToCache({
                  userId: user.profile.id,
                  date,
                  floorId,
                  category,
                  rows: updatedRows,
                  requisitionNo: res.data.requisitionNo || sheetReqNoRef.current || null,
                }).catch(() => {})
              }

              const remaining = await getPendingOperations(currentSheetKey)
              const activeUnconfirmed = remaining.filter(
                (o: PendingSyncOperation) => o.status === 'pending' || o.status === 'failed'
              )
              const remainingUncertain = remaining.filter(
                (o: PendingSyncOperation) => o.status === 'uncertain'
              )
              const conflicts = remaining.filter(
                (o: PendingSyncOperation) => o.status === 'conflict'
              )

              setPendingCount(activeUnconfirmed.length + remainingUncertain.length)
              setConflictCount(conflicts.length)
              setConflictList(conflicts)

              if (conflicts.length > 0) {
                setSaveStatus('conflict')
                setSaveError(conflicts[0].error || 'Stock conflict')
              } else if (remainingUncertain.length > 0) {
                setSaveStatus('uncertain')
                setSaveError(
                  remainingUncertain[0].error || 'Awaiting server receipt confirmation'
                )
              } else if (activeUnconfirmed.length > 0) {
                setSaveStatus('error')
                setSaveError(activeUnconfirmed[0].error || 'Some items failed to sync')
              } else {
                setLastSavedAt(new Date())
                setSaveStatus('saved')
                setSaveError(null)
                await clearSyncedDraftIfClean(currentSheetKey)
              }

              broadcastDailyEntrySyncComplete(user.profile.id, currentSheetKey)
            } else {
              const classified = classifySyncError(res.error || 'Sync failed')
              const delay = computeRetryDelayMs(
                (opsToUpload[0]?.retry_count || 0) + 1,
                classified.kind
              )
              await updateOperationsStatus(
                opIds,
                classified.statusForQueue === 'conflict'
                  ? 'failed'
                  : classified.statusForQueue,
                classified.message,
                {
                  failureKind: classified.kind,
                  nextRetryAt: delay ? Date.now() + delay : null,
                }
              )
              setSaveStatus(
                classified.statusForQueue === 'uncertain' ? 'uncertain' : 'error'
              )
              setSaveError(classified.message)
            }
          } catch (batchErr: unknown) {
            // Network drop / timeout after submit: mark 'uncertain' so next sync checks receipts BEFORE replay
            const classified = classifySyncError(batchErr, { isNetworkException: true })
            const delay = computeRetryDelayMs(
              (opsToUpload[0]?.retry_count || 0) + 1,
              classified.kind
            )
            await updateOperationsStatus(opIds, 'uncertain', classified.message, {
              failureKind: 'uncertain',
              nextRetryAt: delay ? Date.now() + delay : null,
            })
            setSaveStatus('uncertain')
            setSaveError(classified.message)
          }
        } finally {
          isSyncingRef.current = false
        }
      })
    },
    [currentSheetKey, date, floorId, category, user?.profile?.id, refreshQueueCounts]
  )

  // Synchronize pending operations for other sheets (belonging strictly to current user)
  const isSyncingOtherSheetsRef = React.useRef(false)
  const drainAllUserPendingOps = React.useCallback(async (options?: { force?: boolean }) => {
    if (isSyncingOtherSheetsRef.current || !user?.profile?.id) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) return

    const force = Boolean(options?.force)

    try {
      isSyncingOtherSheetsRef.current = true
      const allOps = await getPendingOperations()
      const nowMs = Date.now()
      const otherSheetMap = new Map<string, PendingSyncOperation[]>()
      for (const op of allOps) {
        if (op.sheet_key === currentSheetKey) continue
        if (op.user_id !== user.profile.id) continue
        if (
          op.status === 'pending' ||
          ((op.status === 'uncertain' || op.status === 'failed') &&
            (force || isOperationDueForAutoRetry(op, nowMs)))
        ) {
          const list = otherSheetMap.get(op.sheet_key) || []
          list.push(op)
          otherSheetMap.set(op.sheet_key, list)
        }
      }

      for (const [sKey, sOps] of otherSheetMap.entries()) {
        if (sOps.length === 0) continue
        const firstOp = sOps[0]
        const targetDate = firstOp.entry_date
        const targetFloorId = firstOp.floor_id
        const targetCategory = firstOp.category
        if (!targetDate || !targetFloorId || !targetCategory) continue

        await runWithSyncScopeLock(sKey, async () => {
          // Verify uncertain operations before replay
          const uncertainOps = sOps.filter((o) => o.status === 'uncertain')
          if (uncertainOps.length > 0) {
            try {
              const statusRes = await checkDailyEntryOperationStatusAction({
                date: targetDate,
                floorId: targetFloorId,
                category: targetCategory,
                operationIds: uncertainOps.map((o) => o.client_operation_id),
              })
              if (!statusRes.success || !statusRes.data) return
              const committedSet = new Set(statusRes.data.committedOperationIds)
              const committedIds = uncertainOps
                .filter((o) => committedSet.has(o.client_operation_id))
                .map((o) => o.id)
              const unfoundIds = uncertainOps
                .filter((o) => !committedSet.has(o.client_operation_id))
                .map((o) => o.id)
              if (committedIds.length > 0) await removeConfirmedOperations(committedIds)
              if (unfoundIds.length > 0) await updateOperationsStatus(unfoundIds, 'pending')
            } catch {
              return
            }
          }

          const latestOps = (await getPendingOperations(sKey)).filter(
            (o) =>
              o.user_id === user.profile.id &&
              (o.status === 'pending' ||
                (o.status === 'failed' &&
                  (force || isOperationDueForAutoRetry(o, Date.now()))))
          )
          if (latestOps.length === 0) {
            await clearSyncedDraftIfClean(sKey)
            return
          }

          const opIds = latestOps.map((o) => o.id)
          await updateOperationsStatus(opIds, 'syncing')

          try {
            const res = await batchSyncDailyEntryAction({
              date: targetDate,
              floorId: targetFloorId,
              category: targetCategory,
              operations: latestOps.map((o) => ({
                id: o.id,
                client_operation_id: o.client_operation_id,
                needle_item_id: o.needle_item_id,
                field: o.field,
                value: o.value,
                req_no: o.req_no,
              })),
            })

            if (res.success && res.data) {
              const confirmedIds: string[] = []
              for (const r of res.data.results) {
                if (r.success) {
                  confirmedIds.push(r.id)
                } else if (r.isConflict) {
                  await markOperationConflict(
                    r.id,
                    r.error || 'Stock conflict detected.',
                    r.availableStock
                  )
                } else {
                  const matchedOp = latestOps.find((o) => o.id === r.id)
                  const classified = classifySyncError(r.error || 'Operation failed')
                  const delay = computeRetryDelayMs(
                    (matchedOp?.retry_count || 0) + 1,
                    classified.kind
                  )
                  await updateOperationsStatus(
                    [r.id],
                    classified.statusForQueue === 'conflict'
                      ? 'failed'
                      : classified.statusForQueue,
                    classified.message,
                    {
                      failureKind: classified.kind,
                      nextRetryAt: delay ? Date.now() + delay : null,
                    }
                  )
                }
              }

              if (confirmedIds.length > 0) {
                await removeConfirmedOperations(confirmedIds)
              }
              await clearSyncedDraftIfClean(sKey)
            } else {
              const classified = classifySyncError(res.error || 'Sync failed')
              const delay = computeRetryDelayMs(
                (latestOps[0]?.retry_count || 0) + 1,
                classified.kind
              )
              await updateOperationsStatus(
                opIds,
                classified.statusForQueue === 'conflict'
                  ? 'failed'
                  : classified.statusForQueue,
                classified.message,
                {
                  failureKind: classified.kind,
                  nextRetryAt: delay ? Date.now() + delay : null,
                }
              )
            }
          } catch (sErr: unknown) {
            const classified = classifySyncError(sErr, { isNetworkException: true })
            const delay = computeRetryDelayMs(
              (latestOps[0]?.retry_count || 0) + 1,
              classified.kind
            )
            await updateOperationsStatus(opIds, 'uncertain', classified.message, {
              failureKind: 'uncertain',
              nextRetryAt: delay ? Date.now() + delay : null,
            })
          }
        })
      }
    } catch (err) {
      console.warn('[drainAllUserPendingOps] error:', err)
    } finally {
      isSyncingOtherSheetsRef.current = false
    }
  }, [currentSheetKey, user?.profile?.id])

  const loadSheetDataRef = React.useRef<() => Promise<void>>(async () => {})
  const realtimeReloadTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const scheduleCoalescedReload = React.useCallback(() => {
    if (realtimeReloadTimerRef.current) {
      clearTimeout(realtimeReloadTimerRef.current)
    }
    realtimeReloadTimerRef.current = setTimeout(() => {
      realtimeReloadTimerRef.current = null
      loadSheetDataRef.current().catch(() => {})
    }, 350)
  }, [])

  const inFlightSheetLoadRef = React.useRef<{ key: string; promise: Promise<void> } | null>(null)

  const loadSheetData = React.useCallback(async () => {
    if (!floorId || !category || !date) {
      setLoading(false)
      setRows([])
      setSheetReqNo(null)
      return
    }

    const loadKey = `${user?.profile?.id || 'anon'}:${date}:${floorId}:${category}`
    if (inFlightSheetLoadRef.current && inFlightSheetLoadRef.current.key === loadKey) {
      return inFlightSheetLoadRef.current.promise
    }

    const runLoad = async () => {
      setLoading(true)
      setSaveError(null)
      setRows([]) // Reset state when date/floor/category changes to avoid stale carryover (Section 20)
      setSheetReqNo(null)
      setCoverageIncomplete(false)
      setCoverageError(null)

    let hasLocalCache = false
    if (user?.profile?.id && floorId && category && date) {
      try {
        const cached = await getCachedNeedleSheet({
          userId: user.profile.id,
          date,
          floorId,
          category,
        })

        if (cached.status === 'coverage_incomplete') {
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setRows(cached.rows)
            setSheetReqNo(null)
            setCoverageIncomplete(true)
            setCoverageError(cached.coverageError || 'Connect to network to load stock data for this date.')
            setOfflineNoCache(cached.rows.length === 0)
            setLoading(false)
            return
          }
        } else if (cached.status === 'cached' && cached.rows.length > 0) {
          setRows(cached.rows)
          setSheetReqNo(cached.requisitionNo || null)
          setCoverageIncomplete(false)
          setCoverageError(null)
          setOfflineNoCache(false)
          setLoading(false)
          hasLocalCache = true
        } else if (cached.status === 'empty_assignment') {
          setRows([])
          setCoverageIncomplete(false)
          setCoverageError(null)
          setOfflineNoCache(false)
          setLoading(false)
          hasLocalCache = true
        } else if (cached.status === 'not_cached') {
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setRows([])
            setCoverageIncomplete(true)
            setCoverageError('Connect to network to load stock data for this date.')
            setOfflineNoCache(true)
            setLoading(false)
            return
          }
        }
      } catch (cacheErr) {
        console.warn('[loadSheetData] local cache read error:', cacheErr)
      }
    }

    // Refresh queue counts
    await refreshQueueCounts()

    // If offline, stop here: we already rendered local cache or set offlineNoCache
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setLoading(false)
      return
    }

    try {
      const res = await getDailyEntrySheetAction({
        date,
        floorId,
        category,
      })

      if (res.success && res.data) {
        let finalRows = res.data.rows

        // Recover local draft if present in IndexedDB
        if (currentSheetKey) {
          try {
            const draft = await getSheetDraft(currentSheetKey)
            const pendingOps = await getPendingOperations(currentSheetKey)
            const pendingSet = new Set(
              pendingOps.filter((o: PendingSyncOperation) => o.status !== 'conflict').map((o: PendingSyncOperation) => `${o.needle_item_id}-${o.field}`)
            )

            if (draft && draft.cells && Object.keys(draft.cells).length > 0) {
              finalRows = finalRows.map((r) => {
                const cell = draft.cells[r.needle_item_id]
                if (!cell) return r

                const rcvd = pendingSet.has(`${r.needle_item_id}-received`) && cell.received !== undefined ? cell.received : r.received
                const dvld = pendingSet.has(`${r.needle_item_id}-delivery`) && cell.delivery !== undefined ? cell.delivery : r.delivery
                const bnr = pendingSet.has(`${r.needle_item_id}-bnr`) && cell.bnr !== undefined ? cell.bnr : r.bnr
                const present = computePresentBalance({
                  previous: r.previous,
                  received: rcvd,
                  delivery: dvld,
                  transfer_in: r.transfer_in,
                  transfer_out: r.transfer_out,
                  adjustment: r.adjustment,
                })

                return {
                  ...r,
                  received: rcvd,
                  delivery: dvld,
                  bnr,
                  present,
                  req_no: cell.req_no || r.req_no,
                }
              })
            }

            const uncertainOps = pendingOps.filter(
              (o: PendingSyncOperation) => o.status === 'uncertain'
            )
            const failedOps = pendingOps.filter(
              (o: PendingSyncOperation) => o.status === 'failed'
            )
            const activePendingOps = pendingOps.filter(
              (o: PendingSyncOperation) => o.status === 'pending' || o.status === 'syncing'
            )
            const conflicts = pendingOps.filter((o: PendingSyncOperation) => o.status === 'conflict')
            setPendingCount(uncertainOps.length + failedOps.length + activePendingOps.length)
            setConflictCount(conflicts.length)
            setConflictList(conflicts)

            if (conflicts.length > 0) {
              setSaveStatus('conflict')
              setSaveError(conflicts[0]?.error || 'Stock conflict detected.')
            } else if (uncertainOps.length > 0) {
              setSaveStatus('uncertain')
              setSaveError(uncertainOps[0]?.error || 'Awaiting server receipt confirmation')
            } else if (failedOps.length > 0) {
              setSaveStatus('error')
              setSaveError(failedOps[0]?.error || 'Sync failed. Click Retry to synchronize.')
            } else if (activePendingOps.length > 0) {
              setSaveStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'syncing')
            } else {
              setSaveStatus('idle')
            }
          } catch {}
        }

        setRows(finalRows)
        setSheetReqNo(res.data.requisitionNo || finalRows.find((r) => r.req_no)?.req_no || null)
        setCoverageIncomplete(false)
        setCoverageError(null)
        setOfflineNoCache(false)
        setDbReady(res.data.dbReady)

        // Cache the authoritative sheet snapshot and row specifications
        if (user?.profile?.id) {
          saveSheetSnapshotToCache({
            userId: user.profile.id,
            date,
            floorId,
            category,
            rows: finalRows,
            requisitionNo: res.data.requisitionNo,
          }).catch(() => {})

          // Development parity validation (Section 22)
          if (process.env.NODE_ENV === 'development') {
            getCachedNeedleSheet({
              userId: user.profile.id,
              date,
              floorId,
              category,
            }).then((cachedCheck) => {
              if (cachedCheck.status === 'cached' && cachedCheck.rows.length > 0) {
                const mismatch = cachedCheck.rows.some((cRow) => {
                  const sRow = finalRows.find((r) => r.needle_item_id === cRow.needle_item_id)
                  return sRow && (sRow.previous !== cRow.previous || sRow.present !== cRow.present)
                })
                if (mismatch) {
                  console.warn('[Offline Parity Check] Discrepancy detected between online sheet and local cache for:', {
                    date,
                    floorId,
                    category,
                  })
                }
              }
            }).catch(() => {})
          }
        }

        // If online and pending items exist, trigger sync
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          drainPendingQueue()
        }
      } else {
        if (!hasLocalCache) {
          setRows([])
          toast(res.error || 'Failed to load daily sheet.', 'error')
        } else {
          setSaveStatus('offline')
        }
      }
    } catch (err: any) {
      if (!hasLocalCache) {
        setRows([])
        toast(err.message || 'Error loading daily sheet data.', 'error')
      } else {
        setSaveStatus('offline')
      }
    } finally {
      setLoading(false)
      if (inFlightSheetLoadRef.current?.key === loadKey) {
        inFlightSheetLoadRef.current = null
      }
    }
    }

    const promise = runLoad()
    inFlightSheetLoadRef.current = { key: loadKey, promise }
    return promise
  }, [date, floorId, category, currentSheetKey, drainPendingQueue, toast, user?.profile?.id, refreshQueueCounts])

  React.useEffect(() => {
    loadSheetDataRef.current = loadSheetData
  }, [loadSheetData])

  React.useEffect(() => {
    loadSheetData()
  }, [loadSheetData])

  const handleReload = React.useCallback(async () => {
    if (!date) return
    await loadSheetData()
  }, [loadSheetData, date])


  const loadTransferDetailsForItemRef = React.useRef<(item: DailyEntryRowItem) => Promise<void>>(
    async () => {}
  )

  // ─── Supabase Realtime Multi-Device Sync (Sections 1-30) ──────────────────
  const handleRealtimeTransactionChange = React.useCallback(
    async (payload: RealtimePostgresChangesPayload<RealtimeTransactionRecord>) => {
      const record = (payload.eventType === 'DELETE' ? payload.old : payload.new) as RealtimeTransactionRecord
      if (payload.eventType === 'DELETE' && (!record?.needle_item_id || !record?.transaction_date)) {
        // Under REPLICA IDENTITY DEFAULT, DELETE payloads may carry only primary key `id`.
        // Coalesce authoritative reloads so burst deletes trigger at most one fetch.
        scheduleCoalescedReload()
        return
      }
      if (!record || !record.needle_item_id) return

      const txDate = record.transaction_date
      const txFloorId = record.floor_id
      const needleItemId = record.needle_item_id
      const txType = record.transaction_type
      const txQty = payload.eventType === 'DELETE' ? 0 : Number(record.quantity) || 0

      // Floor isolation
      if (txFloorId && txFloorId !== floorId) return

      // Current Date update (Section 6 & 11)
      if (txDate === date) {
        const field: 'received' | 'delivery' | null =
          txType === 'RECEIVE' ? 'received' : txType === 'ISSUE' ? 'delivery' : null

        // For transfer transactions on the current date, compute exact quantity delta so multiple
        // same-day transfers and deletions preserve existing totals.
        let transferDelta: number | null = null
        let needsAuthoritativeReload = false
        if (txType === 'TRANSFER_IN' || txType === 'TRANSFER_OUT') {
          const oldRecord = payload.old as Partial<RealtimeTransactionRecord> | undefined
          const hasOldQty = oldRecord && oldRecord.quantity !== undefined && oldRecord.quantity !== null
          const oldQty = hasOldQty ? Number(oldRecord.quantity) || 0 : 0

          if (payload.eventType === 'INSERT') {
            transferDelta = txQty
          } else if (payload.eventType === 'UPDATE') {
            if (oldRecord?.floor_id && oldRecord.floor_id !== floorId) {
              transferDelta = txQty
            } else if (hasOldQty) {
              transferDelta = txQty - oldQty
            } else {
              needsAuthoritativeReload = true
            }
          } else if (payload.eventType === 'DELETE') {
            if (hasOldQty) {
              transferDelta = -oldQty
            } else {
              needsAuthoritativeReload = true
            }
          }
        }

        if (needsAuthoritativeReload) {
          loadSheetDataRef.current().catch(() => {})
          if (transferDetailsItemRef.current?.needle_item_id === needleItemId) {
            loadTransferDetailsForItemRef.current(transferDetailsItemRef.current).catch(() => {})
          }
          return
        }

        // Check if current device has uncommitted local pending draft for this cell (Section 10)
        let hasLocalPending = false
        if (field && currentSheetKey) {
          try {
            const draft = await getSheetDraft(currentSheetKey)
            const pendingOps = await getPendingOperations(currentSheetKey)
            hasLocalPending = Boolean(
              draft?.cells?.[needleItemId]?.[field] !== undefined ||
              pendingOps.some(
                (o) =>
                  o.needle_item_id === needleItemId &&
                  o.field === field &&
                  (o.status === 'pending' ||
                    o.status === 'syncing' ||
                    o.status === 'uncertain' ||
                    o.status === 'failed' ||
                    o.status === 'conflict')
              )
            )
          } catch {}
        }

        setRows((prev) => {
          const nextRows = prev.map((r) => {
            if (r.needle_item_id !== needleItemId) return r

            let rcvd = r.received
            let dvld = r.delivery
            let trfIn = r.transfer_in
            let trfOut = r.transfer_out
            let adj = r.adjustment ?? 0
            let rowReqNo = r.req_no
            const trfNote = r.last_transfer_note

            if (txType === 'RECEIVE') {
              if (!hasLocalPending) {
                rcvd = txQty
                if (record.req_no) rowReqNo = record.req_no
              }
            } else if (txType === 'ISSUE') {
              if (!hasLocalPending) {
                dvld = txQty
              }
            } else if (txType === 'TRANSFER_IN' && transferDelta !== null) {
              trfIn = Math.max(0, r.transfer_in + transferDelta)
            } else if (txType === 'TRANSFER_OUT' && transferDelta !== null) {
              trfOut = Math.max(0, r.transfer_out + transferDelta)
            } else if (txType === 'ADJUSTMENT_IN' && transferDelta !== null) {
              adj += transferDelta
            } else if (txType === 'ADJUSTMENT_OUT' && transferDelta !== null) {
              adj -= transferDelta
            }

            const present = computePresentBalance({
              previous: r.previous,
              received: rcvd,
              delivery: dvld,
              transfer_in: trfIn,
              transfer_out: trfOut,
              adjustment: adj,
            })
            return {
              ...r,
              received: rcvd,
              delivery: dvld,
              transfer_in: trfIn,
              transfer_out: trfOut,
              adjustment: adj,
              present,
              req_no: rowReqNo,
              last_transfer_note: trfNote,
            }
          })

          // Update local cache (Section 9)
          if (user?.profile?.id) {
            saveSheetSnapshotToCache({
              userId: user.profile.id,
              date,
              floorId,
              category,
              rows: nextRows,
              requisitionNo: record.req_no || sheetReqNoRef.current || null,
            }).catch(() => {})
          }

          return nextRows
        })

        if (record.req_no && txType === 'RECEIVE' && !hasLocalPending) {
          setSheetReqNo(record.req_no)
        }

        if (
          (txType === 'TRANSFER_IN' || txType === 'TRANSFER_OUT') &&
          transferDetailsItemRef.current?.needle_item_id === needleItemId
        ) {
          loadTransferDetailsForItemRef.current(transferDetailsItemRef.current).catch(() => {})
        }
      } else if (txDate && txDate < date) {
        // Historical change on earlier date (Section 8)
        let delta = 0
        const isAddition = ['OPENING', 'RECEIVE', 'TRANSFER_IN', 'ADJUSTMENT_IN'].includes(txType || '')
        const isSubtraction = ['ISSUE', 'TRANSFER_OUT', 'ADJUSTMENT_OUT'].includes(txType || '')

        if (isAddition || isSubtraction) {
          const mult = isAddition ? 1 : -1
          if (payload.eventType === 'INSERT') {
            delta = mult * txQty
          } else if (payload.eventType === 'UPDATE') {
            const oldRecord = payload.old as Partial<RealtimeTransactionRecord> | undefined
            if (oldRecord?.floor_id && oldRecord.floor_id !== floorId) {
              delta = mult * txQty
            } else {
              const oldQty = Number(oldRecord?.quantity) || 0
              delta = mult * (txQty - oldQty)
            }
          } else if (payload.eventType === 'DELETE') {
            const oldQty = Number((payload.old as any)?.quantity) || 0
            delta = -mult * oldQty
          }
        }

        if (delta !== 0) {
          setRows((prev) => {
            const nextRows = prev.map((r) => {
              if (r.needle_item_id !== needleItemId) return r
              const newPrev = r.previous + delta
              const present = computePresentBalance({
                previous: newPrev,
                received: r.received,
                delivery: r.delivery,
                transfer_in: r.transfer_in,
                transfer_out: r.transfer_out,
                adjustment: r.adjustment,
              })
              return {
                ...r,
                previous: newPrev,
                present,
              }
            })

            if (user?.profile?.id) {
              saveSheetSnapshotToCache({
                userId: user.profile.id,
                date,
                floorId,
                category,
                rows: nextRows,
                requisitionNo: sheetReqNoRef.current || null,
              }).catch(() => {})
            }

            return nextRows
          })
        }
      }
    },
    [date, floorId, category, currentSheetKey, user?.profile?.id]
  )

  const handleRealtimeBnrChange = React.useCallback(
    async (payload: RealtimePostgresChangesPayload<RealtimeBnrRecord>) => {
      const record = (payload.eventType === 'DELETE' ? payload.old : payload.new) as RealtimeBnrRecord
      if (payload.eventType === 'DELETE' && (!record?.needle_item_id || !record?.record_date)) {
        scheduleCoalescedReload()
        return
      }
      if (!record || !record.needle_item_id) return
      if (record.floor_id && record.floor_id !== floorId) return
      if (record.category && record.category !== category) return
      if (record.record_date && record.record_date !== date) return

      const needleItemId = record.needle_item_id
      const bnrQty = payload.eventType === 'DELETE' ? 0 : Number(record.quantity) || 0

      let hasBnrPending = false
      if (currentSheetKey) {
        try {
          const draft = await getSheetDraft(currentSheetKey)
          const pendingOps = await getPendingOperations(currentSheetKey)
          hasBnrPending = Boolean(
            draft?.cells?.[needleItemId]?.bnr !== undefined ||
            pendingOps.some(
              (o) =>
                o.needle_item_id === needleItemId &&
                o.field === 'bnr' &&
                (o.status === 'pending' || o.status === 'syncing' || o.status === 'failed')
            )
          )
        } catch {}
      }

      if (!hasBnrPending) {
        setRows((prev) => {
          const nextRows = prev.map((r) =>
            r.needle_item_id === needleItemId ? { ...r, bnr: bnrQty } : r
          )

          if (user?.profile?.id) {
            saveSheetSnapshotToCache({
              userId: user.profile.id,
              date,
              floorId,
              category,
              rows: nextRows,
              requisitionNo: sheetReqNoRef.current || null,
            }).catch(() => {})
          }

          return nextRows
        })
      }
    },
    [date, floorId, category, currentSheetKey, user?.profile?.id]
  )

  const handleRealtimeSheetChange = React.useCallback(
    (payload: RealtimePostgresChangesPayload<RealtimeSheetRecord>) => {
      const record = payload.new as RealtimeSheetRecord
      if (!record) return
      if (record.floor_id && record.floor_id !== floorId) return
      if (record.category && record.category !== category) return
      if (record.entry_date && record.entry_date !== date) return

      if (record.req_no) {
        setSheetReqNo(record.req_no)
      }
    },
    [date, floorId, category]
  )

  const handleRealtimeReconnect = React.useCallback(() => {
    scheduleCoalescedReload()
  }, [scheduleCoalescedReload])

  // Activate Supabase Realtime multi-device synchronization (Sections 3, 4, 14, 15, 16)
  useDailyEntryRealtime({
    date,
    floorId,
    category,
    enabled: Boolean(user?.profile?.id && floorId && category && date),
    onTransactionChange: handleRealtimeTransactionChange,
    onBnrChange: handleRealtimeBnrChange,
    onSheetChange: handleRealtimeSheetChange,
    onReconnect: handleRealtimeReconnect,
  })

  // Initial mount: recover any abandoned in-flight operations from a previous crash/refresh
  React.useEffect(() => {
    if (!user?.profile?.id) return
    recoverStuckSyncingOps(user.profile.id)
      .then((count) => {
        if (count > 0) {
          isSyncingRef.current = false
          if (typeof navigator !== 'undefined' && navigator.onLine) {
            drainPendingQueue()
          }
        }
      })
      .catch(() => {})
  }, [user?.profile?.id, drainPendingQueue])

  // Periodic background retry scheduler (runs every 30s, honors exponential backoff + jitter & stops non-retryable loops)
  React.useEffect(() => {
    const retryInterval = setInterval(async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return
      if (isSyncingRef.current) return
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return

      if (user?.profile?.id) {
        await recoverStuckSyncingOps(user.profile.id)
      }

      if (currentSheetKey) {
        try {
          const ops = await getPendingOperations(currentSheetKey)
          const nowMs = Date.now()
          const hasDueOp = ops.some(
            (o: PendingSyncOperation) =>
              o.status === 'pending' ||
              ((o.status === 'uncertain' || o.status === 'failed') &&
                isOperationDueForAutoRetry(o, nowMs))
          )

          if (hasDueOp) {
            void drainPendingQueue()
          }
        } catch {}
      }

      void drainAllUserPendingOps()
    }, 30_000)

    let syncChannel: BroadcastChannel | null = null
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        syncChannel = new BroadcastChannel(SYNC_BROADCAST_CHANNEL)
        syncChannel.onmessage = (event) => {
          const msg = event?.data as { type?: string; userId?: string; sheetKey?: string } | undefined
          if (!msg || msg.type !== 'queue-synced' || !user?.profile?.id) return
          if (msg.userId === user.profile.id && msg.sheetKey === currentSheetKey) {
            void refreshQueueCounts()
          }
        }
      } catch {
        syncChannel = null
      }
    }

    return () => {
      clearInterval(retryInterval)
      if (realtimeReloadTimerRef.current) {
        clearTimeout(realtimeReloadTimerRef.current)
        realtimeReloadTimerRef.current = null
      }
      try {
        syncChannel?.close()
      } catch {}
    }
  }, [currentSheetKey, drainPendingQueue, drainAllUserPendingOps, user?.profile?.id, refreshQueueCounts])

  // Connectivity detection, visibility resume & multi-tab recovery
  React.useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true)
      if (user?.profile?.id) {
        await recoverStuckSyncingOps(user.profile.id)
      }
      isSyncingRef.current = false
      await drainPendingQueue()
      drainAllUserPendingOps()
      await loadSheetDataRef.current()
      if (user?.profile?.id) {
        getAuthorizedNeedleMasterCacheAction()
          .then((res) => {
            if (res.success && res.data) {
              saveAuthorizedMasterCatalogToCache(res.data).catch(() => {})
            }
          })
          .catch(() => {})
      }
    }

    const handleOffline = () => {
      setIsOnline(false)
      setSaveStatus('offline')
    }

    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'hidden') {
        // App backgrounded or tab hidden on mobile: flush pending debounce immediately
        if (syncDebounceTimer.current) {
          clearTimeout(syncDebounceTimer.current)
          syncDebounceTimer.current = null
        }
        drainPendingQueue()
      } else if (document.visibilityState === 'visible') {
        // App restored to foreground: recover interrupted in-flight ops, then auto-sync
        if (user?.profile?.id) {
          await recoverStuckSyncingOps(user.profile.id)
        }
        isSyncingRef.current = false
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          drainPendingQueue()
          drainAllUserPendingOps()
        }
      }
    }

    const handleFocus = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        drainPendingQueue()
      }
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('focus', handleFocus)

    // Unload warning if changes are pending
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pendingCount > 0) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [drainPendingQueue, drainAllUserPendingOps, pendingCount, user?.profile?.id])

  // 3. Handle cell changes: Instant React state -> Immediate IndexedDB draft -> Debounced sync
  const handleCellChange = React.useCallback(
    (needleItemId: string, field: 'received' | 'delivery' | 'bnr', value: number) => {
      // 0. Stock validation for delivery: Delivery cannot exceed available stock
      if (field === 'delivery') {
        const targetRow = rowsRef.current.find((r) => r.needle_item_id === needleItemId)
        if (targetRow) {
          const availableStock = computeAvailableStockForDelivery({
            previous: targetRow.previous,
            received: targetRow.received,
            transfer_in: targetRow.transfer_in,
            transfer_out: targetRow.transfer_out,
            adjustment: targetRow.adjustment,
          })
          if (value > availableStock) {
            toast(`Delivery cannot exceed available stock (${availableStock}).`, 'error')
            return
          }
        }
      }

      // 1. Immediate local row recalculation for snappy responsiveness
      setRows((prev) =>
        prev.map((r) => {
          if (r.needle_item_id !== needleItemId) return r

          const newRcvd = field === 'received' ? value : r.received
          const newDvld = field === 'delivery' ? value : r.delivery
          const newBnr = field === 'bnr' ? value : r.bnr
          const newPresent = computePresentBalance({
            previous: r.previous,
            received: newRcvd,
            delivery: newDvld,
            transfer_in: r.transfer_in,
            transfer_out: r.transfer_out,
            adjustment: r.adjustment,
          })
          const newReqNo =
            field === 'received'
              ? newRcvd > 0
                ? r.req_no || sheetReqNoRef.current || null
                : null
              : r.req_no

          return {
            ...r,
            received: newRcvd,
            delivery: newDvld,
            present: newPresent,
            bnr: newBnr,
            req_no: newReqNo,
          }
        })
      )

      // 2. Intercept 1st receive of the floor if no requisition number set yet
      if (field === 'received' && value > 0 && !sheetReqNoRef.current) {
        const targetItem = rowsRef.current.find((r) => r.needle_item_id === needleItemId)
        if (targetItem) {
          setRequisitionPrompt({ item: targetItem, value })
          return
        }
      }

      // 3. Save locally to IndexedDB IMMEDIATELY
      if (user?.profile?.id) {
        const targetReqNo =
          field === 'received'
            ? value > 0
              ? sheetReqNoRef.current || undefined
              : null
            : undefined

        saveCellDraftAndEnqueueOp({
          userId: user.profile.id,
          date,
          floorId,
          category,
          needleItemId,
          field,
          value,
          reqNo: targetReqNo,
        })
          .then(() => {
            refreshQueueCounts()
          })
          .catch(console.error)
      }

      // 4. Update status indicator
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSaveStatus('offline')
      } else {
        setSaveStatus('syncing')
      }

      // 5. Schedule debounced sync (800ms)
      if (syncDebounceTimer.current) {
        clearTimeout(syncDebounceTimer.current)
      }
      syncDebounceTimer.current = setTimeout(() => {
        drainPendingQueue()
      }, 800)
    },
    [user?.profile?.id, date, floorId, category, drainPendingQueue, refreshQueueCounts]
  )

  const handleManualRetry = React.useCallback(async () => {
    if (!currentSheetKey) return
    try {
      const ops = await getPendingOperations(currentSheetKey)
      const retryable = ops.filter(
        (o: PendingSyncOperation) =>
          o.status === 'failed' ||
          o.status === 'uncertain' ||
          o.status === 'pending' ||
          o.status === 'syncing'
      )
      const conflicts = ops.filter((o: PendingSyncOperation) => o.status === 'conflict')

      if (retryable.length > 0) {
        setSaveStatus('syncing')
        await drainPendingQueue({ force: true })
        await drainAllUserPendingOps({ force: true })
        await refreshQueueCounts()
      } else if (conflicts.length > 0) {
        setConflictList(conflicts)
        setConflictModalOpen(true)
      } else {
        await drainAllUserPendingOps({ force: true })
        await refreshQueueCounts()
      }
    } catch (err: unknown) {
      await refreshQueueCounts()
      if (err instanceof Error) {
        toast(err.message || 'Retry failed', 'error')
      }
    }
  }, [currentSheetKey, drainPendingQueue, drainAllUserPendingOps, refreshQueueCounts, toast])

  // Conflict Resolution Handlers
  const handleResolveConflictEdit = React.useCallback(
    async (operationId: string, newDvld: number) => {
      try {
        const res = await resolveConflictEdit({ operationId, newDvld })
        if (!res.success) {
          toast(res.error || 'Failed to resolve conflict.', 'error')
          return
        }

        const ops = await getPendingOperations(currentSheetKey)
        const op = ops.find((o) => o.id === operationId)
        const needleItemId = op?.needle_item_id

        if (needleItemId) {
          setRows((prev) =>
            prev.map((r) => {
              if (r.needle_item_id === needleItemId) {
                const present = computePresentBalance({
                  previous: r.previous,
                  received: r.received,
                  delivery: newDvld,
                  transfer_in: r.transfer_in,
                  transfer_out: r.transfer_out,
                  adjustment: r.adjustment,
                })
                return {
                  ...r,
                  delivery: newDvld,
                  present,
                }
              }
              return r
            })
          )

          if (user?.profile?.id) {
            saveSheetSnapshotToCache({
              userId: user.profile.id,
              date,
              floorId,
              category,
              rows: rowsRef.current.map((r) =>
                r.needle_item_id === needleItemId
                  ? {
                      ...r,
                      delivery: newDvld,
                      present: computePresentBalance({
                        previous: r.previous,
                        received: r.received,
                        delivery: newDvld,
                        transfer_in: r.transfer_in,
                        transfer_out: r.transfer_out,
                        adjustment: r.adjustment,
                      }),
                    }
                  : r
              ),
              requisitionNo: sheetReqNoRef.current || null,
            }).catch(() => {})
          }
        }

        toast(`Delivery quantity updated to ${newDvld}. Resyncing...`, 'success')
        await refreshQueueCounts()

        if (typeof navigator === 'undefined' || navigator.onLine) {
          drainPendingQueue()
        }
      } catch (err: unknown) {
        if (err instanceof Error) {
          toast(err.message || 'Failed to resolve conflict', 'error')
        }
      }
    },
    [currentSheetKey, user?.profile?.id, date, floorId, category, refreshQueueCounts, drainPendingQueue, toast]
  )

  const handleDiscardConflict = React.useCallback(
    async (operationId: string) => {
      try {
        const res = await discardConflictOperation({ operationId })
        if (!res.success) {
          toast(res.error || 'Failed to discard conflict.', 'error')
          return
        }

        toast('Conflicted delivery change discarded.', 'info')
        await refreshQueueCounts()
        await loadSheetData()
      } catch (err: unknown) {
        if (err instanceof Error) {
          toast(err.message || 'Failed to discard conflict', 'error')
        }
      }
    },
    [refreshQueueCounts, loadSheetData, toast]
  )


  // 4. Handle Requisition Number Confirmation
  const handleConfirmRequisition = async (enteredReqNo: string, applyToAll: boolean) => {
    if (editingRowReqNo) {
      const rowItem = editingRowReqNo
      setEditingRowReqNo(null)

      if (applyToAll) {
        setSheetReqNo(enteredReqNo)
        setRows((prev) =>
          prev.map((r) => (r.received > 0 ? { ...r, req_no: enteredReqNo } : r))
        )
      } else {
        setRows((prev) =>
          prev.map((r) =>
            r.needle_item_id === rowItem.needle_item_id
              ? { ...r, req_no: enteredReqNo }
              : r
          )
        )
      }

      if (user?.profile?.id) {
        saveCellDraftAndEnqueueOp({
          userId: user.profile.id,
          date,
          floorId,
          category,
          needleItemId: rowItem.needle_item_id,
          field: 'received',
          value: rowItem.received,
          reqNo: enteredReqNo,
        })
          .then(() => refreshQueueCounts())
          .catch(console.error)

        saveSheetSnapshotToCache({
          userId: user.profile.id,
          date,
          floorId,
          category,
          rows: rowsRef.current.map((r) =>
            applyToAll
              ? (r.received > 0 ? { ...r, req_no: enteredReqNo } : r)
              : (r.needle_item_id === rowItem.needle_item_id ? { ...r, req_no: enteredReqNo } : r)
          ),
          requisitionNo: applyToAll ? enteredReqNo : (sheetReqNoRef.current || enteredReqNo),
        }).catch(() => {})
      }

      try {
        const res = await updateRowRequisitionNoAction({
          date,
          floorId,
          category,
          needleItemId: rowItem.needle_item_id,
          reqNo: enteredReqNo,
          applyToAll,
        })
        if (res.success) {
          toast(`Requisition number updated: ${enteredReqNo}`, 'success')
        } else {
          toast(res.error || 'Failed to sync requisition number online.', 'error')
        }
      } catch (err: any) {
        toast(err.message || 'Error updating row requisition number.', 'error')
      }
    } else if (requisitionPrompt) {
      const { item, value } = requisitionPrompt
      setRequisitionPrompt(null)
      sheetReqNoRef.current = enteredReqNo
      setSheetReqNo(enteredReqNo)

      // 1. Immediately update React state with requisition number and recalculated row
      setRows((prev) =>
        prev.map((r) =>
          r.needle_item_id === item.needle_item_id
            ? {
                ...r,
                received: value,
                present: computePresentBalance({
                  previous: r.previous,
                  received: value,
                  delivery: r.delivery,
                  transfer_in: r.transfer_in,
                  transfer_out: r.transfer_out,
                  adjustment: r.adjustment,
                }),
                req_no: enteredReqNo,
              }
            : r.received > 0 && applyToAll
            ? { ...r, req_no: enteredReqNo }
            : r
        )
      )

      // 2. Persist to local IndexedDB draft and pending queue immediately
      if (user?.profile?.id) {
        saveCellDraftAndEnqueueOp({
          userId: user.profile.id,
          date,
          floorId,
          category,
          needleItemId: item.needle_item_id,
          field: 'received',
          value,
          reqNo: enteredReqNo,
        })
          .then(() => refreshQueueCounts())
          .catch(console.error)

        saveSheetSnapshotToCache({
          userId: user.profile.id,
          date,
          floorId,
          category,
          rows: rowsRef.current.map((r) =>
            r.needle_item_id === item.needle_item_id
              ? {
                  ...r,
                  received: value,
                  present: computePresentBalance({
                    previous: r.previous,
                    received: value,
                    delivery: r.delivery,
                    transfer_in: r.transfer_in,
                    transfer_out: r.transfer_out,
                    adjustment: r.adjustment,
                  }),
                  req_no: enteredReqNo,
                }
              : r.received > 0 && applyToAll
              ? { ...r, req_no: enteredReqNo }
              : r
          ),
          requisitionNo: enteredReqNo,
        }).catch(() => {})
      }

      toast(`Requisition number set: ${enteredReqNo}`, 'success')

      // 3. Trigger debounced sync to Supabase
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSaveStatus('offline')
      } else {
        setSaveStatus('syncing')
        if (syncDebounceTimer.current) clearTimeout(syncDebounceTimer.current)
        syncDebounceTimer.current = setTimeout(() => {
          drainPendingQueue()
        }, 400)
      }
    } else if (manualReqModalOpen) {
      setManualReqModalOpen(false)
      setSheetReqNo(enteredReqNo)
      setRows((prev) =>
        prev.map((r) => (r.received > 0 ? { ...r, req_no: enteredReqNo } : r))
      )
      if (user?.profile?.id) {
        saveSheetSnapshotToCache({
          userId: user.profile.id,
          date,
          floorId,
          category,
          rows: rowsRef.current.map((r) => (r.received > 0 ? { ...r, req_no: enteredReqNo } : r)),
          requisitionNo: enteredReqNo,
        }).catch(() => {})
      }
      try {
        const res = await updateSheetRequisitionNoAction({
          date,
          floorId,
          category,
          reqNo: enteredReqNo,
        })
        if (res.success) {
          toast(`Requisition number updated: ${enteredReqNo}`, 'success')
        } else {
          toast(res.error || 'Failed to sync requisition number online.', 'error')
        }
      } catch (err: any) {
        toast(err.message || 'Error updating requisition number.', 'error')
      }
    }
  }

  const handleCloseRequisition = () => {
    if (requisitionPrompt) {
      const { item } = requisitionPrompt
      setRows((prev) =>
        prev.map((r) =>
          r.needle_item_id === item.needle_item_id
            ? {
                ...r,
                received: 0,
                present: computePresentBalance({
                  previous: r.previous,
                  received: 0,
                  delivery: r.delivery,
                  transfer_in: r.transfer_in,
                  transfer_out: r.transfer_out,
                  adjustment: r.adjustment,
                }),
              }
            : r
        )
      )
      toast('Requisition number is mandatory for receiving stock.', 'warning')
      setRequisitionPrompt(null)
    }
    setEditingRowReqNo(null)
    setManualReqModalOpen(false)
  }

  // 5. Handle Floor Transfer
  const handleTransferConfirm = async (data: {
    toFloorId: string
    quantity: number
    receiverName: string
    reqNo?: string
    operationId: string
  }) => {
    if (!transferItem) return { success: false, error: 'No item selected' }

    const res = await transferFloorStockAction({
      date,
      fromFloorId: floorId,
      toFloorId: data.toFloorId,
      category,
      needleItemId: transferItem.needle_item_id,
      quantity: data.quantity,
      receiverName: data.receiverName,
      reqNo: data.reqNo,
      operationId: data.operationId,
    })

    if (res.success) {
      toast(
        res.data?.idempotent
          ? `Transfer already confirmed (${data.quantity} of ${transferItem.item_code}).`
          : `Transferred ${data.quantity} of ${transferItem.item_code} successfully.`,
        'success'
      )
      await reconcileAfterTransferMutation({
        transferDate: date,
        needleItemId: transferItem.needle_item_id,
        affectedFloorIds: [floorId, data.toFloorId],
      })
    }

    return res
  }

  // 6. Inspect / Edit / Delete Floor Transfers
  const loadTransferDetailsForItem = React.useCallback(
    async (item: DailyEntryRowItem) => {
      setTransferDetailsLoading(true)
      setTransferDetailsError(null)
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setTransferDetailsList([])
          setTransferDetailsError('Offline mode: connect to the internet to inspect or manage transfers.')
          return
        }
        const res = await getFloorTransfersForRowAction({
          date,
          floorId,
          category,
          needleItemId: item.needle_item_id,
          needleName: `${item.item_code} — ${item.needle_type} (${item.size_dia})`,
        })
        if (res.success && res.data) {
          setTransferDetailsList(res.data.transfers)
        } else {
          setTransferDetailsList([])
          setTransferDetailsError(res.error || 'Failed to load transfer records.')
        }
      } catch (err: unknown) {
        setTransferDetailsList([])
        setTransferDetailsError(
          err instanceof Error ? err.message : 'Network error loading transfer details.'
        )
      } finally {
        setTransferDetailsLoading(false)
      }
    },
    [date, floorId, category]
  )

  loadTransferDetailsForItemRef.current = loadTransferDetailsForItem

  const handleOpenTransferDetails = React.useCallback(
    (item: DailyEntryRowItem) => {
      setTransferDetailsItem(item)
      setTransferDetailsList([])
      loadTransferDetailsForItem(item)
    },
    [loadTransferDetailsForItem]
  )

  const reconcileAfterTransferMutation = React.useCallback(
    async (params: {
      transferDate: string
      needleItemId: string
      affectedFloorIds: string[]
      removedTransactionIds?: string[]
    }) => {
      if (user?.profile?.id) {
        await reconcileTransferCacheInIndexedDB({
          userId: user.profile.id,
          category,
          needleItemId: params.needleItemId,
          transferDate: params.transferDate,
          affectedFloorIds: params.affectedFloorIds,
          removedTransactionIds: params.removedTransactionIds,
        }).catch(() => {})
      }

      await loadSheetData()

      if (typeof navigator === 'undefined' || navigator.onLine) {
        getOfflineStockHistorySyncAction({
          categories: [category],
          floorIds: params.affectedFloorIds,
        })
          .then((syncRes) => {
            if (syncRes.success && syncRes.data) {
              saveOfflineStockHistoryToCache(syncRes.data).catch(() => {})
            }
          })
          .catch(() => {})
      }
    },
    [user?.profile?.id, category, loadSheetData]
  )

  const handleTransferEditConfirm = async (params: {
    transfer: FloorTransferDetail
    newToFloorId: string
    newQuantity: number
    newReceiverName: string
    newReqNo: string
    operationId: string
  }) => {
    const res = await editFloorTransferAction({
      category: params.transfer.category,
      transferId: params.transfer.transferId,
      newToFloorId: params.newToFloorId,
      newQuantity: params.newQuantity,
      newReceiverName: params.newReceiverName,
      newReqNo: params.newReqNo,
      operationId: params.operationId,
    })

    if (!res.success || !res.data) {
      return { success: false, error: res.error || 'Failed to update transfer.' }
    }

    toast('Floor transfer updated successfully.', 'success')

    const affectedFloorIds = Array.from(
      new Set([res.data.fromFloorId, res.data.oldToFloorId, res.data.newToFloorId])
    )
    const removedIds =
      res.data.oldToFloorId !== res.data.newToFloorId && params.transfer.transferInId
        ? [params.transfer.transferInId]
        : []

    await reconcileAfterTransferMutation({
      transferDate: res.data.transferDate,
      needleItemId: res.data.needleItemId,
      affectedFloorIds,
      removedTransactionIds: removedIds,
    })

    return { success: true }
  }

  const handleTransferDeleteConfirm = async (params: {
    transfer: FloorTransferDetail
    operationId: string
  }) => {
    const res = await deleteFloorTransferAction({
      category: params.transfer.category,
      transferId: params.transfer.transferId,
      operationId: params.operationId,
    })

    if (!res.success || !res.data) {
      return { success: false, error: res.error || 'Failed to delete transfer.' }
    }

    toast('Floor transfer deleted and stock reversed across both floors.', 'success')

    const removedIds = [
      res.data.transferOutId,
      ...(res.data.transferInId ? [res.data.transferInId] : []),
    ]
    await reconcileAfterTransferMutation({
      transferDate: res.data.transferDate,
      needleItemId: res.data.needleItemId,
      affectedFloorIds: [res.data.fromFloorId, res.data.toFloorId],
      removedTransactionIds: removedIds,
    })

    return { success: true }
  }

  // Filter rows by search term
  const filteredRows = React.useMemo(() => {
    if (!searchTerm.trim()) return rows
    const term = searchTerm.toLowerCase().trim()
    return rows.filter(
      (r) =>
        r.item_code.toLowerCase().includes(term) ||
        r.needle_type.toLowerCase().includes(term) ||
        (r.size_dia && r.size_dia.toLowerCase().includes(term)) ||
        r.brand.toLowerCase().includes(term)
    )
  }, [rows, searchTerm])

  const currentFloorObj = authorizedFloors.find((f) => f.id === floorId) || null

  return (
    <div className="space-y-1.5 w-full max-w-full">
      {/* Floating Sticky Save Status & Reload on Scroll (following Needle Master, Image 4) */}
      <div
        className={`fixed top-[56px] right-4 lg:right-8 z-40 transition-all duration-300 ease-out ${
          isScrolled
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 -translate-y-2 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-700/90 shadow-md rounded-full">
          <SaveStatusIndicator
            status={saveStatus}
            lastSavedAt={lastSavedAt}
            errorMessage={saveError}
            pendingCount={pendingCount}
            conflictCount={conflictCount}
            onRetry={handleManualRetry}
            onOpenConflicts={() => setConflictModalOpen(true)}
          />
          <button
            type="button"
            onClick={loadSheetData}
            disabled={loading || !date}
            title="Reload sheet data"
            className="p-1 rounded-full text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Daily Entry Header Bar with inline reload button (Image 3) */}
      <DailyEntryHeader
        date={date}
        onDateChange={setDate}
        floorId={floorId}
        onFloorChange={setFloorId}
        category={category}
        onCategoryChange={handleCategoryChange}
        authorizedFloors={authorizedFloors}
        allowedCategories={allowedCategories}
        saveStatus={saveStatus}
        lastSavedAt={lastSavedAt}
        saveError={saveError}
        pendingCount={pendingCount}
        conflictCount={conflictCount}
        onRetry={handleManualRetry}
        onOpenConflicts={() => setConflictModalOpen(true)}
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        user={user}
        onReload={handleReload}
        disabled={loading}
      />

      {/* Database Warning Banner (if tables awaiting migration) */}
      {!dbReady && (
        <div className="flex items-start gap-2.5 p-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded text-xs text-amber-900 dark:text-amber-200">
          <Database className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-xs">
              Daily Entry transaction tables not detected.
            </p>
            <p className="text-[10px] text-amber-800/80 dark:text-amber-300/80">
              Please execute migration file{' '}
              <code className="px-1 py-0.2 bg-amber-100 dark:bg-amber-900/60 rounded font-mono text-[9px]">
                supabase/migrations/20261023100000_needle_daily_entry_v1.sql
              </code>{' '}
              in your Supabase SQL Editor.
            </p>
          </div>
        </div>
      )}

      {/* Full in-view Spreadsheet Table (Image 2) */}
      <DailyEntryTable
        key={currentSheetKey}
        sheetKey={currentSheetKey}
        rows={filteredRows}
        loading={loading}
        offlineNoCache={offlineNoCache}
        coverageIncomplete={coverageIncomplete}
        coverageMessage={coverageError}
        onCellChange={handleCellChange}
        onOpenTransfer={setTransferItem}
        onOpenTransferDetails={handleOpenTransferDetails}
        onEditReqNo={setEditingRowReqNo}
      />

      {/* Requisition Number Modal (Image 1) */}
      {(Boolean(requisitionPrompt) || Boolean(editingRowReqNo) || manualReqModalOpen) && (
        <RequisitionModal
          isOpen={true}
          onClose={handleCloseRequisition}
          item={requisitionPrompt?.item || editingRowReqNo || rows[0] || null}
          receivedQty={requisitionPrompt?.value || editingRowReqNo?.received || 0}
          initialReqNo={editingRowReqNo?.req_no || sheetReqNo || ''}
          defaultApplyToAll={Boolean(requisitionPrompt || manualReqModalOpen)}
          onConfirm={handleConfirmRequisition}
        />
      )}

      {/* Transfer Dialog Modal */}
      {Boolean(transferItem) && (
        <TransferModal
          isOpen={true}
          onClose={() => setTransferItem(null)}
          item={transferItem}
          currentFloor={currentFloorObj}
          activeFloors={allActiveFloors}
          onConfirm={handleTransferConfirm}
        />
      )}

      {/* Transfer Details / Edit / Delete Modal */}
      {Boolean(transferDetailsItem) && (
        <TransferDetailsModal
          isOpen={true}
          onClose={() => setTransferDetailsItem(null)}
          item={transferDetailsItem}
          floorId={floorId}
          floorName={currentFloorObj?.name || 'Floor'}
          floors={allActiveFloors}
          date={date}
          category={category}
          transfers={transferDetailsList}
          loadingTransfers={transferDetailsLoading}
          loadError={transferDetailsError}
          isOnline={isOnline}
          canEditTransfer={canEditTransfer}
          canDeleteTransfer={canDeleteTransfer}
          onEditConfirm={handleTransferEditConfirm}
          onDeleteConfirm={handleTransferDeleteConfirm}
          onReloadTransfers={() => {
            if (transferDetailsItem) loadTransferDetailsForItem(transferDetailsItem)
          }}
        />
      )}

      {/* Conflict Resolution Modal */}
      {conflictModalOpen && (
        <ConflictResolutionModal
          isOpen={true}
          onClose={() => setConflictModalOpen(false)}
          conflicts={conflictList}
          onResolveEdit={handleResolveConflictEdit}
          onDiscard={handleDiscardConflict}
          authorizedFloors={authorizedFloors}
          rows={rows}
        />
      )}
    </div>
  )
}
