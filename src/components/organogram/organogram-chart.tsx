'use client'

import * as React from 'react'
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  Minimize2,
  ScanSearch,
  RefreshCw,
  Users,
  Network,
  Building2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  computeOrganogramColumns,
  ORGANOGRAM_CARD_GAP_PX,
  ORGANOGRAM_GROUP_CARD_WIDTH_PX,
  ORGANOGRAM_SENIOR_CARD_WIDTH_PX,
} from '@/lib/organogram/layout'
import type {
  OrganogramBuiltTree,
  OrganogramEmployeeCardData,
  OrganogramGeneralSettings,
  OrganogramTreeNode,
} from '@/lib/organogram/types'

interface OrganogramChartProps {
  general: OrganogramGeneralSettings
  tree: OrganogramBuiltTree
  onRefresh?: () => void
  isRefreshing?: boolean
  isPreview?: boolean
  emptyActionHref?: string
  emptyActionLabel?: string
}

interface RoleTone {
  headerBg: string
  tabClass: string
  cardClass: string
  groupBorderClass: string
  avatarClass: string
  idBadgeClass: string
}

const ROLE_LEVEL_TONES: RoleTone[] = [
  {
    // Level 0: Highest Role — Deep Navy Blue
    headerBg: 'bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-900 text-white',
    tabClass:
      'bg-gradient-to-r from-slate-800 via-blue-950 to-slate-800 text-white border border-slate-700/80 shadow-xs',
    cardClass:
      'bg-gradient-to-br from-white via-slate-50 to-slate-200/70 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800/90 border border-slate-300/90 dark:border-slate-700 shadow-md',
    groupBorderClass: 'border-blue-900/35 dark:border-indigo-500/40',
    avatarClass: 'from-slate-800 to-blue-900',
    idBadgeClass: 'bg-slate-200/80 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  },
  {
    // Level 1: Second Role — Royal Blue
    headerBg: 'bg-gradient-to-r from-blue-800 via-blue-700 to-indigo-700 text-white',
    tabClass:
      'bg-gradient-to-r from-blue-800 via-blue-700 to-indigo-700 text-white border border-blue-600/70 shadow-xs',
    cardClass:
      'bg-gradient-to-br from-white via-blue-50/35 to-slate-200/65 dark:from-slate-900 dark:via-slate-900 dark:to-blue-950/40 border border-blue-300/70 dark:border-blue-800/70 shadow-md',
    groupBorderClass: 'border-blue-500/40 dark:border-blue-500/40',
    avatarClass: 'from-blue-700 to-indigo-700',
    idBadgeClass: 'bg-blue-100/90 text-blue-900 dark:bg-blue-900/40 dark:text-blue-200',
  },
  {
    // Level 2: Third Role — Teal / Indigo
    headerBg: 'bg-gradient-to-r from-indigo-700 via-indigo-600 to-violet-600 text-white',
    tabClass:
      'bg-gradient-to-r from-indigo-700 via-indigo-600 to-violet-600 text-white border border-indigo-500/60 shadow-2xs',
    cardClass:
      'bg-gradient-to-br from-white via-indigo-50/55 to-purple-100/55 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/40 border border-indigo-200/90 dark:border-indigo-800/60 shadow-sm',
    groupBorderClass: 'border-indigo-300/85 dark:border-indigo-700/70',
    avatarClass: 'from-indigo-600 to-violet-600',
    idBadgeClass: 'bg-indigo-100/90 text-indigo-900 dark:bg-indigo-900/40 dark:text-indigo-200',
  },
  {
    // Level 3+: Operational Level — Teal / Soft Indigo
    headerBg: 'bg-gradient-to-r from-teal-700 via-teal-600 to-cyan-700 text-white',
    tabClass:
      'bg-gradient-to-r from-teal-700 via-teal-600 to-cyan-700 text-white border border-teal-600/50 shadow-2xs',
    cardClass:
      'bg-gradient-to-br from-white via-slate-50 to-indigo-100/45 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800/60 border border-slate-300/80 dark:border-slate-700/80 shadow-xs',
    groupBorderClass: 'border-teal-600/35 dark:border-teal-500/40',
    avatarClass: 'from-teal-600 to-cyan-700',
    idBadgeClass:
      'bg-teal-50 text-teal-800 border border-teal-200/60 dark:bg-teal-950/40 dark:text-teal-200 dark:border-teal-800/50',
  },
]

function getRoleTone(level: number): RoleTone {
  return ROLE_LEVEL_TONES[Math.min(Math.max(0, level), ROLE_LEVEL_TONES.length - 1)]
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'E'
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase()
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase()
}

function PortraitBox({
  name,
  avatarUrl,
  fallbackGradient,
  senior,
}: {
  name: string
  avatarUrl: string | null
  fallbackGradient: string
  senior: boolean
}) {
  const [hasError, setHasError] = React.useState(false)

  React.useEffect(() => {
    setHasError(false)
  }, [avatarUrl])

  const initials = getInitials(name)
  const showImage = Boolean(avatarUrl) && !hasError
  // Exact 35:45 (7:9) passport proportions
  const sizeClass = senior ? 'w-[70px] h-[90px]' : 'w-[56px] h-[72px]'

  return (
    <div
      className={`relative ${sizeClass} aspect-[35/45] rounded-md overflow-hidden border border-slate-300/90 dark:border-slate-700 bg-sky-100/50 dark:bg-slate-800 shadow-2xs shrink-0`}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl!}
          alt={name}
          loading="lazy"
          decoding="async"
          onError={() => setHasError(true)}
          className="w-full h-full object-cover object-top select-none"
          draggable={false}
        />
      ) : (
        <div
          className={`w-full h-full bg-gradient-to-br ${fallbackGradient} flex items-center justify-center text-white select-none`}
          aria-hidden="true"
        >
          <span className={`${senior ? 'text-lg' : 'text-sm'} font-bold tracking-wide`}>
            {initials}
          </span>
        </div>
      )}
    </div>
  )
}

function EmployeeCard({
  roleLabel,
  level,
  employee,
  general,
  senior = false,
  widthPx,
  hideRoleTab = false,
}: {
  roleLabel: string
  level: number
  employee: OrganogramEmployeeCardData | null
  general: OrganogramGeneralSettings
  senior?: boolean
  widthPx?: number
  hideRoleTab?: boolean
}) {
  const tone = getRoleTone(level)

  return (
    <div
      style={widthPx ? { width: `${widthPx}px` } : undefined}
      className={`relative rounded-xl ${tone.cardClass} transition-shadow duration-150 hover:shadow-lg shrink-0 ${
        senior ? 'p-2.5 min-h-[112px]' : 'p-2 min-h-[92px]'
      }`}
    >
      <div className={`flex items-stretch ${senior ? 'gap-3' : 'gap-2'}`}>
        {/* Left: Passport Portrait */}
        <div className="flex items-center shrink-0">
          {employee ? (
            <PortraitBox
              name={employee.name}
              avatarUrl={employee.avatar_url}
              fallbackGradient={tone.avatarClass}
              senior={senior}
            />
          ) : (
            <div
              className={`${
                senior ? 'w-[70px] h-[90px]' : 'w-[56px] h-[72px]'
              } aspect-[35/45] rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/60 flex items-center justify-center text-[10px] text-ink-muted text-center px-1`}
            >
              Vacant
            </div>
          )}
        </div>

        {/* Right: Role Label Header (when standalone) + Name / Designation / Visibility Fields */}
        <div className="min-w-0 flex-1 flex flex-col">
          {!hideRoleTab && (
            <div className="flex justify-center">
              <div
                className={`w-full rounded-md ${tone.tabClass} ${
                  senior ? 'px-2.5 py-1 text-[11px]' : 'px-1.5 py-0.5 text-[10px]'
                } font-bold tracking-wide text-center truncate`}
                title={roleLabel}
              >
                {roleLabel}
              </div>
            </div>
          )}

          <div
            className={`flex-1 flex flex-col items-center justify-center text-center ${
              !hideRoleTab ? (senior ? 'pt-1.5' : 'pt-1') : ''
            } space-y-[2px]`}
          >
            {employee ? (
              <>
                <p
                  className={`${
                    senior ? 'text-[13.5px]' : 'text-xs'
                  } font-bold text-slate-900 dark:text-slate-100 leading-tight line-clamp-2 break-words`}
                  title={employee.name}
                >
                  {employee.name}
                </p>

                {general.showDesignation && (
                  <p
                    className={`${
                      senior ? 'text-[11.5px]' : 'text-[10.5px]'
                    } leading-tight line-clamp-2 break-words ${
                      employee.designation_name
                        ? 'text-slate-700 dark:text-slate-300 font-medium'
                        : 'text-ink-muted/60 italic'
                    }`}
                    title={employee.designation_name || 'No designation'}
                  >
                    {employee.designation_name || 'No designation'}
                  </p>
                )}

                {general.showDepartment && general.departmentName && (
                  <p
                    className={`${
                      senior ? 'text-[11px]' : 'text-[10px]'
                    } text-slate-600 dark:text-slate-400 font-medium leading-tight line-clamp-1`}
                    title={general.departmentName}
                  >
                    {general.departmentName}
                  </p>
                )}

                {general.showEmployeeId && employee.employee_id && (
                  <span
                    className={`mt-0.5 inline-block px-1.5 py-[1px] rounded text-[9.5px] font-mono font-semibold ${tone.idBadgeClass}`}
                  >
                    {employee.employee_id}
                  </span>
                )}
              </>
            ) : (
              <p className="text-[11px] text-ink-muted italic">No active employees assigned</p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function DownArrowConnector({ height = 28 }: { height?: number }) {
  return (
    <div className="flex flex-col items-center shrink-0" aria-hidden="true">
      <div
        style={{ height: `${Math.max(8, height - 7)}px` }}
        className="w-[2px] bg-slate-500 dark:bg-slate-400"
      />
      <svg
        width="10"
        height="7"
        viewBox="0 0 10 7"
        className="text-slate-600 dark:text-slate-300 -mt-[1px]"
      >
        <polygon points="0,0 10,0 5,7" fill="currentColor" />
      </svg>
    </div>
  )
}

/**
 * Wide horizontally-expanding container used for multi-employee roles (e.g. lower-level operational groups).
 * Displays the configured role label at top center and arranges member cards left-to-right across
 * responsive columns with automatic row wrapping and NO peer-to-peer arrows.
 */
function EmployeeGroupContainer({
  node,
  general,
  cols,
}: {
  node: OrganogramTreeNode
  general: OrganogramGeneralSettings
  cols: number
}) {
  const tone = getRoleTone(node.level)
  const effectiveCols = Math.max(1, Math.min(cols, Math.max(1, node.employees.length)))

  return (
    <div
      className={`rounded-xl border ${tone.groupBorderClass} bg-surface/95 shadow-sm overflow-hidden`}
    >
      {/* Top Center Group Header Banner */}
      <div
        className={`px-4 py-2 ${tone.headerBg} flex items-center justify-center relative gap-2`}
      >
        <h3
          className="text-xs sm:text-[13px] font-bold uppercase tracking-wider text-center truncate px-8"
          title={node.displayLabel}
        >
          {node.displayLabel}
        </h3>
        <span
          className="absolute right-3 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/20 text-white"
          title={`${node.employees.length} active employee${node.employees.length === 1 ? '' : 's'}`}
        >
          <Users className="w-2.5 h-2.5" />
          <span>{node.employees.length}</span>
        </span>
      </div>

      {/* Horizontal CSS Grid of Employee Cards */}
      <div className="p-4 bg-slate-50/70 dark:bg-slate-900/45">
        {node.employees.length === 0 ? (
          <div className="py-4 px-6 rounded-lg border border-dashed border-surface-border text-center min-w-[240px]">
            <p className="text-xs font-medium text-ink-muted">No active employees assigned</p>
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${effectiveCols}, ${ORGANOGRAM_GROUP_CARD_WIDTH_PX}px)`,
              gap: `${ORGANOGRAM_CARD_GAP_PX}px`,
            }}
            className="justify-center"
          >
            {node.employees.map((employee) => (
              <EmployeeCard
                key={employee.id}
                roleLabel={node.displayLabel}
                level={node.level}
                employee={employee}
                general={general}
                senior={false}
                widthPx={ORGANOGRAM_GROUP_CARD_WIDTH_PX}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function HierarchyNodeView({
  node,
  general,
  viewportWidth,
  siblingCount,
}: {
  node: OrganogramTreeNode
  general: OrganogramGeneralSettings
  viewportWidth: number
  siblingCount: number
}) {
  const isSingleOrEmpty = node.employees.length <= 1
  const hasChildren = node.children.length > 0

  // Use wide group container for multi-employee roles (and leaf roles with multiple employees);
  // keep higher-level single/empty roles as crisp centered cards along the vertical central axis.
  const useGroupContainer = node.employees.length > 1

  const cols = computeOrganogramColumns({
    employeeCount: node.employees.length,
    siblingCount,
    viewportWidth,
  })

  const seniorWidth = Math.min(
    ORGANOGRAM_SENIOR_CARD_WIDTH_PX,
    Math.max(220, Math.floor((viewportWidth - 48) / Math.max(1, siblingCount)))
  )

  return (
    <div className="flex flex-col items-center">
      {/* 1. Current Level Node: Single centered card OR wide horizontal employee group */}
      {useGroupContainer ? (
        <EmployeeGroupContainer node={node} general={general} cols={cols} />
      ) : (
        <EmployeeCard
          roleLabel={node.displayLabel}
          level={node.level}
          employee={isSingleOrEmpty ? (node.employees[0] ?? null) : null}
          general={general}
          senior={hasChildren}
          widthPx={hasChildren ? seniorWidth : Math.max(228, Math.min(seniorWidth, 248))}
        />
      )}

      {/* 2. Straight Vertical Downward Connectors (single chain) or Branching Bus (multiple child roles) */}
      {hasChildren && (
        <div className="flex flex-col items-center">
          {node.children.length === 1 ? (
            <>
              <DownArrowConnector height={28} />
              <HierarchyNodeView
                node={node.children[0]}
                general={general}
                viewportWidth={viewportWidth}
                siblingCount={1}
              />
            </>
          ) : (
            <>
              <div className="w-[2px] h-5 bg-slate-500 dark:bg-slate-400" aria-hidden="true" />
              <div className="flex items-start justify-center">
                {node.children.map((child, idx) => {
                  const isFirst = idx === 0
                  const isLast = idx === node.children.length - 1

                  return (
                    <div key={child.roleId} className="relative flex flex-col items-center px-4 pt-7">
                      {!isFirst && (
                        <div
                          className="absolute top-0 left-0 right-1/2 h-[2px] bg-slate-500 dark:bg-slate-400"
                          aria-hidden="true"
                        />
                      )}
                      {!isLast && (
                        <div
                          className="absolute top-0 left-1/2 right-0 h-[2px] bg-slate-500 dark:bg-slate-400"
                          aria-hidden="true"
                        />
                      )}
                      <div className="absolute top-0 left-1/2 -translate-x-1/2" aria-hidden="true">
                        <DownArrowConnector height={28} />
                      </div>
                      <HierarchyNodeView
                        node={child}
                        general={general}
                        viewportWidth={viewportWidth}
                        siblingCount={node.children.length}
                      />
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function OrganogramChart({
  general,
  tree,
  onRefresh,
  isRefreshing = false,
  isPreview = false,
  emptyActionHref,
  emptyActionLabel,
}: OrganogramChartProps) {
  const wrapperRef = React.useRef<HTMLDivElement>(null)
  const viewportRef = React.useRef<HTMLDivElement>(null)
  const treeContentRef = React.useRef<HTMLDivElement>(null)

  const [zoom, setZoom] = React.useState<number>(1)
  const [viewportWidth, setViewportWidth] = React.useState<number>(1120)
  const [treeNaturalSize, setTreeNaturalSize] = React.useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  })
  const [isFullscreen, setIsFullscreen] = React.useState<boolean>(false)
  const [isExpandedFallback, setIsExpandedFallback] = React.useState<boolean>(false)

  const dragStateRef = React.useRef<{
    active: boolean
    startX: number
    startY: number
    scrollLeft: number
    scrollTop: number
  }>({ active: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 })
  const [isDragging, setIsDragging] = React.useState(false)

  React.useEffect(() => {
    const vp = viewportRef.current
    if (!vp) return

    const syncViewport = () => {
      if (vp.clientWidth > 0) {
        setViewportWidth(vp.clientWidth)
      }
    }

    syncViewport()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(syncViewport)
      observer.observe(vp)
      return () => observer.disconnect()
    }
    window.addEventListener('resize', syncViewport)
    return () => window.removeEventListener('resize', syncViewport)
  }, [isFullscreen, isExpandedFallback])

  React.useEffect(() => {
    const el = treeContentRef.current
    if (!el) return

    const updateSize = () => {
      setTreeNaturalSize({
        width: el.scrollWidth,
        height: el.scrollHeight,
      })
    }

    updateSize()

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateSize)
      observer.observe(el)
      return () => observer.disconnect()
    }
  }, [tree, general, viewportWidth])

  React.useEffect(() => {
    const handleFsChange = () => {
      const fsEl = document.fullscreenElement
      setIsFullscreen(Boolean(fsEl && wrapperRef.current && fsEl === wrapperRef.current))
    }
    document.addEventListener('fullscreenchange', handleFsChange)
    return () => document.removeEventListener('fullscreenchange', handleFsChange)
  }, [])

  const handleZoomIn = () => setZoom((prev) => Math.min(1.6, Number((prev + 0.1).toFixed(2))))
  const handleZoomOut = () => setZoom((prev) => Math.max(0.25, Number((prev - 0.1).toFixed(2))))
  const handleResetZoom = () => setZoom(1)

  const handleFitToScreen = React.useCallback(() => {
    const viewport = viewportRef.current
    const content = treeContentRef.current
    if (!viewport || !content) return

    const availableWidth = Math.max(240, viewport.clientWidth - 36)
    const availableHeight = Math.max(220, viewport.clientHeight - 36)
    const contentW = Math.max(1, content.scrollWidth)
    const contentH = Math.max(1, content.scrollHeight)

    const fitScale = Math.min(availableWidth / contentW, availableHeight / contentH, 1)
    setZoom(Math.max(0.25, Number(fitScale.toFixed(2))))

    requestAnimationFrame(() => {
      if (viewportRef.current) {
        viewportRef.current.scrollLeft = 0
        viewportRef.current.scrollTop = 0
      }
    })
  }, [])

  const handleToggleFullscreen = async () => {
    if (isFullscreen) {
      try {
        await document.exitFullscreen()
      } catch {
        setIsFullscreen(false)
      }
      return
    }

    if (isExpandedFallback) {
      setIsExpandedFallback(false)
      return
    }

    if (wrapperRef.current && typeof wrapperRef.current.requestFullscreen === 'function') {
      try {
        await wrapperRef.current.requestFullscreen()
        return
      } catch {
        // Fallback below when Fullscreen API is unavailable
      }
    }
    setIsExpandedFallback(true)
  }

  const handlePointerDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const target = e.target as HTMLElement
    if (target.closest('button, a, input, select')) return
    const vp = viewportRef.current
    if (!vp) return

    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: vp.scrollLeft,
      scrollTop: vp.scrollTop,
    }
    setIsDragging(true)
  }

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active || !viewportRef.current) return
    const dx = e.clientX - dragStateRef.current.startX
    const dy = e.clientY - dragStateRef.current.startY
    viewportRef.current.scrollLeft = dragStateRef.current.scrollLeft - dx
    viewportRef.current.scrollTop = dragStateRef.current.scrollTop - dy
  }

  const stopDragging = () => {
    if (dragStateRef.current.active) {
      dragStateRef.current.active = false
      setIsDragging(false)
    }
  }

  const isOverlayOpen = isFullscreen || isExpandedFallback
  const scaledWidth = treeNaturalSize.width > 0 ? Math.ceil(treeNaturalSize.width * zoom) : undefined
  const scaledHeight = treeNaturalSize.height > 0 ? Math.ceil(treeNaturalSize.height * zoom) : undefined

  return (
    <div
      ref={wrapperRef}
      className={`flex flex-col bg-surface border border-surface-border rounded-erp shadow-sm overflow-hidden ${
        isExpandedFallback ? 'fixed inset-3 z-50 shadow-2xl' : ''
      } ${isFullscreen ? 'w-screen h-screen rounded-none' : ''}`}
    >
      {/* Header & Controls Bar (Preserved Unchanged) */}
      <div className="px-4 py-3 bg-gradient-to-r from-slate-50 via-white to-slate-50 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800 border-b border-surface-border flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {general.showDepartment && general.departmentName && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-brand/10 text-brand border border-brand/20">
                <Building2 className="w-3 h-3" />
                <span>{general.departmentName}</span>
              </span>
            )}
            {isPreview && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                Live Preview
              </span>
            )}
          </div>

          <h2 className="text-base sm:text-lg font-bold text-ink tracking-tight truncate">
            {general.title || 'MCD Department Organogram'}
          </h2>

          {general.subtitle && (
            <p className="text-xs text-ink-muted truncate">{general.subtitle}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Summary Badges */}
          <div className="hidden sm:flex items-center gap-1.5 mr-1 text-[11px] font-medium text-ink-muted">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-erp bg-surface-muted border border-surface-border">
              <Network className="w-3.5 h-3.5 text-brand" />
              <span>{tree.totalVisibleRoles} Roles</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-erp bg-surface-muted border border-surface-border">
              <Users className="w-3.5 h-3.5 text-emerald-600" />
              <span>{tree.totalVisibleEmployees} Staff</span>
            </span>
          </div>

          {/* Zoom Controls */}
          <div className="inline-flex items-center rounded-erp border border-surface-border bg-surface p-0.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleZoomOut}
              disabled={zoom <= 0.25}
              title="Zoom Out"
              aria-label="Zoom Out"
              className="h-7 px-2"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </Button>
            <span className="px-2 text-[11px] font-mono font-semibold text-ink min-w-[46px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleZoomIn}
              disabled={zoom >= 1.6}
              title="Zoom In"
              aria-label="Zoom In"
              className="h-7 px-2"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetZoom}
            title="Reset Zoom to 100%"
            className="h-8 px-2.5 text-xs"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleFitToScreen}
            disabled={tree.roots.length === 0}
            title="Fit Organogram to Screen"
            className="h-8 px-2.5 text-xs"
          >
            <ScanSearch className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Fit</span>
          </Button>

          {!isPreview && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleToggleFullscreen}
              title={isOverlayOpen ? 'Exit Full Screen' : 'Full Screen'}
              className="h-8 px-2.5 text-xs"
            >
              {isOverlayOpen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Exit Full Screen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Full Screen</span>
                </>
              )}
            </Button>
          )}

          {onRefresh && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onRefresh}
              disabled={isRefreshing}
              title="Refresh Organogram Data"
              className="h-8 px-2.5 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Scrollable / Pannable Centered Tree Canvas */}
      <div
        ref={viewportRef}
        onMouseDown={handlePointerDown}
        onMouseMove={handlePointerMove}
        onMouseUp={stopDragging}
        onMouseLeave={stopDragging}
        className={`relative w-full overflow-auto bg-gradient-to-br from-slate-100/90 via-white to-indigo-50/40 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 ${
          isOverlayOpen
            ? 'flex-1 min-h-0'
            : isPreview
            ? 'min-h-[420px] max-h-[65vh]'
            : 'min-h-[540px] max-h-[calc(100vh-205px)]'
        } ${isDragging ? 'cursor-grabbing select-none' : 'cursor-grab'}`}
      >
        {tree.roots.length === 0 ? (
          <div className="min-h-[380px] flex flex-col items-center justify-center p-8 text-center">
            <div className="w-12 h-12 rounded-2xl bg-brand/10 text-brand flex items-center justify-center mb-3">
              <Network className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-ink">Organogram Hierarchy Not Configured</h3>
            <p className="text-xs text-ink-muted max-w-md mt-1.5 leading-relaxed">
              No visible roles have been added to the Organogram hierarchy yet. Administrators can
              configure role levels, parent links, and display labels in System Settings.
            </p>
            {emptyActionHref && emptyActionLabel && (
              <a
                href={emptyActionHref}
                className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-erp bg-brand text-white text-xs font-semibold hover:bg-brand/90 transition-colors"
              >
                <span>{emptyActionLabel}</span>
              </a>
            )}
          </div>
        ) : (
          <div className="min-w-full min-h-full p-5 sm:p-6 flex justify-center items-start">
            <div
              style={{
                width: scaledWidth ? `${scaledWidth}px` : undefined,
                height: scaledHeight ? `${scaledHeight}px` : undefined,
              }}
              className="relative shrink-0 mx-auto"
            >
              <div
                ref={treeContentRef}
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: 'top left',
                }}
                className="inline-flex items-start justify-center gap-8"
              >
                {tree.roots.map((rootNode) => (
                  <HierarchyNodeView
                    key={rootNode.roleId}
                    node={rootNode}
                    general={general}
                    viewportWidth={Math.floor(
                      (viewportWidth - 36) / Math.max(1, tree.roots.length)
                    )}
                    siblingCount={1}
                  />
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Hint */}
      <div className="px-4 py-2 bg-surface border-t border-surface-border flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <span>Drag background or scroll to pan across branches.</span>
        <div className="flex sm:hidden items-center gap-3">
          <span>{tree.totalVisibleRoles} Roles</span>
          <span>{tree.totalVisibleEmployees} Staff</span>
        </div>
        {tree.skippedMissingRoleCount > 0 && (
          <span className="text-amber-600 dark:text-amber-400">
            {tree.skippedMissingRoleCount} inactive/deleted role configuration
            {tree.skippedMissingRoleCount === 1 ? '' : 's'} omitted.
          </span>
        )}
      </div>
    </div>
  )
}
