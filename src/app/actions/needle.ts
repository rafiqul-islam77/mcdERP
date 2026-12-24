'use server'

import { getAdminClient } from '@/lib/supabase/admin'
import { requireActiveAccount } from '@/lib/auth'
import { hasPermission } from '@/lib/permissions'
import { createAuditLog } from '@/lib/audit'
import { NeedleItemSchema } from '@/lib/validation/schemas'
import { revalidatePath } from 'next/cache'
import { REF_CACHE_TAGS, revalidateReferenceTags } from '@/lib/cache/reference-cache'
import type { ActionResult, NeedleGroup, NeedleRowItem, Floor } from '@/types'
import { getNeedleCatalog } from '@/lib/needles/catalogs'
import { fetchAllRowsPaginated as sharedFetchAllRowsPaginated } from '@/lib/supabase/pagination'

// Supabase caps each response. Delegate to the shared range pagination helper
// while preserving { data, error } contract for callers in needle actions.
async function fetchAllNeedleRows(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>
): Promise<{ data: any[] | null; error: any }> {
  try {
    const rows = await sharedFetchAllRowsPaginated<any>(
      () => ({
        range: (from: number, to: number) => fetchPage(from, to),
      }),
      500
    )
    return { data: rows, error: null }
  } catch (error) {
    return { data: null, error }
  }
}

async function actorHasPerm(
  actor: { isSiteAdmin: boolean; profile: { id: string }; permissions?: string[] },
  key: string
): Promise<boolean> {
  if (actor.isSiteAdmin) return true
  if (Array.isArray(actor.permissions)) {
    return actor.permissions.includes(key)
  }
  return hasPermission(actor.profile.id, key)
}

/**
 * Fetch all needle items with their multi-floor assignments for the specified needle group.
 * Each page reads its own catalog and assignments; empty tables remain empty.
 */
export async function getNeedleMasterDataAction(params: {
  needleGroup: NeedleGroup
  floorId?: string
  brand?: string
  needleType?: string
  search?: string
}): Promise<
  ActionResult<{
    items: NeedleRowItem[]
    floors: (Floor & { location_name?: string })[]
    distinctBrands: string[]
    distinctNeedleTypes: string[]
    dbReady: boolean
    totalCount: number
  }>
> {
  const actor = await requireActiveAccount()
  const permKey =
    params.needleGroup === 'ideal_needle'
      ? 'needle_management.ideal_needle.view'
      : 'needle_management.needle.view'

  const canView = await actorHasPerm(actor, permKey)

  if (!canView) {
    return {
      success: false,
      error: 'You do not have permission to view needle master data.',
    }
  }

  const catalog = getNeedleCatalog(params.needleGroup)
  const admin = getAdminClient()

  // 1. Fetch active floors with locations for checkbox matrix
  let floors: (Floor & { location_name?: string })[] = []
  try {
    const { data: floorData, error: floorError } = await admin
      .from('floors')
      .select('id, code, name, floor_location_id, description, active, sort_order, floor_locations(id, name, code)')
      .eq('active', true)
      .order('sort_order', { ascending: true })

    if (floorError) throw floorError
    if (floorData) {
      floors = floorData.map((f: any) => ({
        ...f,
        location_name: f.floor_locations?.name || null,
      }))
    }
  } catch (err) {
    console.warn('Error fetching floors:', err)
    return { success: false, error: 'Unable to load floors. Please try again.' }
  }

  // Read only the requested catalog and its own floor assignments.
  let dbReady = true
  let rawItems: any[] = []
  let rawAssignments: any[] = []

  try {
    const { data: itemData, error: itemError } = await fetchAllNeedleRows((from, to) => admin
      .from(catalog.items)
      .select('*')
      .order('item_code', { ascending: true })
      .range(from, to)
    )

    if (itemError) {
      if (['42P01', 'PGRST205'].includes(itemError.code) || itemError.message?.includes('does not exist')) {
        dbReady = false
      } else {
        throw itemError
      }
    } else if (itemData) {
      rawItems = itemData
    }

    if (dbReady) {
      const selectCols = params.needleGroup === 'needle'
        ? 'needle_item_id, floor_id, entry_type'
        : 'needle_item_id, floor_id'

      let { data: assignData, error: assignError } = await fetchAllNeedleRows((from, to) => admin
        .from(catalog.assignments)
        .select(selectCols)
        .order('needle_item_id', { ascending: true })
        .order('floor_id', { ascending: true })
        .range(from, to)
      )

      // Fallback if entry_type column does not exist on remote DB yet
      if (assignError && (assignError.code === '42703' || assignError.message?.includes('entry_type'))) {
        const fallback = await fetchAllNeedleRows((from, to) => admin
          .from(catalog.assignments)
          .select('needle_item_id, floor_id')
          .order('needle_item_id', { ascending: true })
          .order('floor_id', { ascending: true })
          .range(from, to)
        )
        assignData = fallback.data
        assignError = fallback.error
      }

      if (assignError) {
        if (['42P01', 'PGRST205'].includes(assignError.code)) {
          dbReady = false
        } else {
          throw assignError
        }
      } else if (assignData) {
        rawAssignments = assignData
      }
    }
  } catch (err: any) {
    console.warn('Database query failed:', err?.message)
    return { success: false, error: 'Unable to load needle records. Please try again.' }
  }

  if (!dbReady) {
    rawItems = []
    rawAssignments = []
  }

  // Build Assignment lookup: needle_item_id -> floor_id[]
  // For Normal Needle, separate into newAssignmentMap and runningAssignmentMap
  const assignmentMap = new Map<string, string[]>()
  const newAssignmentMap = new Map<string, string[]>()
  const runningAssignmentMap = new Map<string, string[]>()

  for (const a of rawAssignments) {
    const list = assignmentMap.get(a.needle_item_id) || []
    if (!list.includes(a.floor_id)) list.push(a.floor_id)
    assignmentMap.set(a.needle_item_id, list)

    if (params.needleGroup === 'needle') {
      if (a.entry_type === 'running') {
        const rList = runningAssignmentMap.get(a.needle_item_id) || []
        if (!rList.includes(a.floor_id)) rList.push(a.floor_id)
        runningAssignmentMap.set(a.needle_item_id, rList)
      } else if (a.entry_type === 'new') {
        const nList = newAssignmentMap.get(a.needle_item_id) || []
        if (!nList.includes(a.floor_id)) nList.push(a.floor_id)
        newAssignmentMap.set(a.needle_item_id, nList)
      } else {
        // If entry_type not populated, associate to both
        const nList = newAssignmentMap.get(a.needle_item_id) || []
        if (!nList.includes(a.floor_id)) nList.push(a.floor_id)
        newAssignmentMap.set(a.needle_item_id, nList)

        const rList = runningAssignmentMap.get(a.needle_item_id) || []
        if (!rList.includes(a.floor_id)) rList.push(a.floor_id)
        runningAssignmentMap.set(a.needle_item_id, rList)
      }
    }
  }

  const allRows: NeedleRowItem[] = []
  for (const item of rawItems) {
    const assignedFloorIds = assignmentMap.get(item.id) || []
    const newFloorIds = params.needleGroup === 'needle'
      ? (newAssignmentMap.get(item.id) || [])
      : assignedFloorIds
    const runningFloorIds = params.needleGroup === 'needle'
      ? (runningAssignmentMap.get(item.id) || [])
      : assignedFloorIds

    allRows.push({
      id: item.id,
      item_id: item.id,
      description_item: item.description_item,
      item_code: item.item_code,
      tac_inventory_item_code: item.tac_inventory_item_code || null,
      needle_type: item.needle_type,
      size_dia: item.size_dia ?? '',
      brand: item.brand,
      unit_price_bdt: item.unit_price_bdt == null ? null : Number(item.unit_price_bdt),
      unit_price_usd: item.unit_price_usd == null ? null : Number(item.unit_price_usd),
      active: item.active ?? true,
      floor_ids: assignedFloorIds,
      new_floor_ids: newFloorIds,
      running_floor_ids: runningFloorIds,
      floor_id: assignedFloorIds[0] || null,
      needle_group: params.needleGroup,
    })
  }

  // Distinct brands and needle types for filter dropdowns
  const distinctBrands = Array.from(new Set(rawItems.map((i) => i.brand?.trim()).filter(Boolean))).sort()
  const distinctNeedleTypes = Array.from(new Set(rawItems.map((i) => i.needle_type?.trim()).filter(Boolean))).sort()

  // Apply In-Memory Filters (Search, Floor, Brand, NeedleType)
  let filtered = allRows

  if (params.search && params.search.trim()) {
    const q = params.search.trim().toLowerCase()
    filtered = filtered.filter(
      (r) =>
        r.item_code.toLowerCase().includes(q) ||
        (r.tac_inventory_item_code && r.tac_inventory_item_code.toLowerCase().includes(q)) ||
        r.needle_type.toLowerCase().includes(q) ||
        r.brand.toLowerCase().includes(q) ||
        r.size_dia.toLowerCase().includes(q) ||
        r.description_item.toLowerCase().includes(q)
    )
  }

  if (params.floorId) {
    if (params.floorId === 'unassigned') {
      filtered = filtered.filter(
        (r) =>
          r.floor_ids.length === 0 &&
          (!r.new_floor_ids || r.new_floor_ids.length === 0) &&
          (!r.running_floor_ids || r.running_floor_ids.length === 0)
      )
    } else {
      filtered = filtered.filter(
        (r) =>
          r.floor_ids.includes(params.floorId!) ||
          r.new_floor_ids?.includes(params.floorId!) ||
          r.running_floor_ids?.includes(params.floorId!)
      )
    }
  }

  if (params.brand) {
    filtered = filtered.filter((r) => r.brand.toLowerCase() === params.brand?.toLowerCase())
  }

  if (params.needleType) {
    filtered = filtered.filter((r) => r.needle_type.toLowerCase() === params.needleType?.toLowerCase())
  }

  return {
    success: true,
    data: {
      items: filtered,
      floors,
      distinctBrands,
      distinctNeedleTypes,
      dbReady,
      totalCount: filtered.length,
    },
  }
}

/**
 * Toggle a single floor checkbox for a needle item.
 * Adds or removes the record from this catalog's floor assignments.
 */
export async function toggleNeedleFloorAction(params: {
  item_id: string
  floor_id: string
  checked: boolean
  needle_group: NeedleGroup
  entry_type?: 'new' | 'running'
}): Promise<ActionResult<{ floor_ids: string[]; entry_type?: 'new' | 'running' }>> {
  const actor = await requireActiveAccount()
  const permKey =
    params.needle_group === 'ideal_needle'
      ? 'needle_management.ideal_needle.edit'
      : 'needle_management.needle.edit'

  const canEdit = await actorHasPerm(actor, permKey)

  if (!canEdit) {
    return {
      success: false,
      error: 'You do not have permission to modify needle master data.',
    }
  }

  const catalog = getNeedleCatalog(params.needle_group)
  const admin = getAdminClient()
  const { item_id, floor_id, checked, needle_group, entry_type = 'new' } = params

  try {
    if (needle_group === 'needle') {
      if (checked) {
        let { error } = await admin.from(catalog.assignments).upsert(
          {
            needle_item_id: item_id,
            floor_id,
            entry_type,
          },
          { onConflict: 'needle_item_id,floor_id,entry_type' }
        )
        if (error && (error.code === '42703' || error.message?.includes('entry_type'))) {
          // Fallback if entry_type column does not exist on remote DB yet
          const fb = await admin.from(catalog.assignments).upsert(
            { needle_item_id: item_id, floor_id },
            { onConflict: 'needle_item_id,floor_id' }
          )
          error = fb.error
        }
        if (error) throw error
      } else {
        const delQuery = admin.from(catalog.assignments).delete().eq('needle_item_id', item_id).eq('floor_id', floor_id)
        const { error: delErr } = await delQuery.eq('entry_type', entry_type)
        if (delErr) {
          if (delErr.code === '42703' || delErr.message?.includes('entry_type')) {
            const { error: fbErr } = await admin.from(catalog.assignments).delete().eq('needle_item_id', item_id).eq('floor_id', floor_id)
            if (fbErr) throw fbErr
          } else {
            throw delErr
          }
        }
      }
    } else {
      if (checked) {
        const { error } = await admin.from(catalog.assignments).upsert(
          { needle_item_id: item_id, floor_id },
          { onConflict: 'needle_item_id,floor_id' }
        )
        if (error) throw error
      } else {
        const { error } = await admin
          .from(catalog.assignments)
          .delete()
          .eq('needle_item_id', item_id)
          .eq('floor_id', floor_id)
        if (error) throw error
      }
    }

    await createAuditLog({
      actorUserId: actor.profile.id,
      eventType:
        needle_group === 'ideal_needle'
          ? (checked ? 'IDEAL_NEEDLE_FLOOR_ASSIGNED' : 'IDEAL_NEEDLE_FLOOR_REMOVED')
          : (checked ? 'NEEDLE_FLOOR_ASSIGNED' : 'NEEDLE_FLOOR_REMOVED'),
      entityType: catalog.assignments,
      entityId: `${item_id}:${floor_id}`,
      newData: checked ? { needle_item_id: item_id, floor_id, needle_group, entry_type } : null,
      oldData: !checked ? { needle_item_id: item_id, floor_id, needle_group, entry_type } : null,
    })

    revalidateReferenceTags([
      needle_group === 'ideal_needle'
        ? REF_CACHE_TAGS.ASSIGNMENTS_IDLE
        : REF_CACHE_TAGS.ASSIGNMENTS_NORMAL,
    ])

    // Fetch updated floor assignments for this item and entry_type
    const query = admin.from(catalog.assignments).select('floor_id').eq('needle_item_id', item_id)
    if (needle_group === 'needle') {
      const { data: typedData, error: typedErr } = await query.eq('entry_type', entry_type)
      if (!typedErr && typedData) {
        return {
          success: true,
          data: { floor_ids: typedData.map((a: any) => a.floor_id), entry_type },
        }
      }
      if (typedErr && !(typedErr.code === '42703' || typedErr.message?.includes('entry_type'))) {
        throw typedErr
      }
    }

    const { data: updatedAssignments, error: updAssignErr } = await admin
      .from(catalog.assignments)
      .select('floor_id')
      .eq('needle_item_id', item_id)
    if (updAssignErr) throw updAssignErr

    const floorIds = (updatedAssignments || []).map((a: any) => a.floor_id)

    return {
      success: true,
      data: { floor_ids: floorIds, entry_type },
    }
  } catch (err: any) {
    console.error('Error toggling needle floor:', err)
    return {
      success: false,
      error: err.message || 'Failed to update floor assignment.',
    }
  }
}

/**
 * Bulk set / check all at once / clear all floors for a needle item.
 */
export async function bulkSetNeedleFloorsAction(params: {
  item_id: string
  floor_ids: string[]
  needle_group: NeedleGroup
  entry_type?: 'new' | 'running'
}): Promise<ActionResult<{ floor_ids: string[]; entry_type?: 'new' | 'running' }>> {
  const actor = await requireActiveAccount()
  const permKey =
    params.needle_group === 'ideal_needle'
      ? 'needle_management.ideal_needle.edit'
      : 'needle_management.needle.edit'

  const canEdit = await actorHasPerm(actor, permKey)

  if (!canEdit) {
    return {
      success: false,
      error: 'You do not have permission to modify needle master data.',
    }
  }

  const catalog = getNeedleCatalog(params.needle_group)
  const admin = getAdminClient()
  const { item_id, floor_ids, needle_group, entry_type = 'new' } = params
  const distinctIds = Array.from(new Set(floor_ids))

  try {
    if (needle_group === 'needle') {
      let rpcSucceeded = false
      const { error: rpcErr } = await admin.rpc(catalog.setFloorsRpc, {
        p_item_id: item_id,
        p_floor_ids: distinctIds,
        p_entry_type: entry_type,
      })
      if (!rpcErr) {
        rpcSucceeded = true
      } else if (!(rpcErr.code === '42883' || rpcErr.code === 'PGRST202' || rpcErr.code === '42703' || rpcErr.message?.includes('entry_type'))) {
        throw rpcErr
      }

      if (!rpcSucceeded) {
        // Direct transactional update
        const { error: delErr } = await admin
          .from(catalog.assignments)
          .delete()
          .eq('needle_item_id', item_id)
          .eq('entry_type', entry_type)

        if (delErr) {
          if (delErr.code === '42703' || delErr.message?.includes('entry_type')) {
            const { error: fbDelErr } = await admin.from(catalog.assignments).delete().eq('needle_item_id', item_id)
            if (fbDelErr) throw fbDelErr
          } else {
            throw delErr
          }
        }

        if (distinctIds.length > 0) {
          const toInsert = distinctIds.map((fId) => ({
            needle_item_id: item_id,
            floor_id: fId,
            entry_type,
          }))
          const { error: insErr } = await admin.from(catalog.assignments).insert(toInsert)
          if (insErr) {
            if (insErr.code === '42703' || insErr.message?.includes('entry_type')) {
              // Fallback without entry_type
              const { error: fbDel2Err } = await admin.from(catalog.assignments).delete().eq('needle_item_id', item_id)
              if (fbDel2Err) throw fbDel2Err
              const { error: fbInsErr } = await admin.from(catalog.assignments).insert(
                distinctIds.map((fId) => ({ needle_item_id: item_id, floor_id: fId }))
              )
              if (fbInsErr) throw fbInsErr
            } else {
              throw insErr
            }
          }
        }
      }
    } else {
      const { error } = await admin.rpc(catalog.setFloorsRpc, {
        p_item_id: item_id,
        p_floor_ids: distinctIds,
      })
      if (error) throw error
    }

    await createAuditLog({
      actorUserId: actor.profile.id,
      eventType:
        needle_group === 'ideal_needle'
          ? 'IDEAL_NEEDLE_FLOOR_ASSIGNED'
          : 'NEEDLE_FLOOR_ASSIGNED',
      entityType: catalog.assignments,
      entityId: item_id,
      newData: { needle_item_id: item_id, floor_ids: distinctIds, needle_group, entry_type },
    })

    revalidateReferenceTags([
      needle_group === 'ideal_needle'
        ? REF_CACHE_TAGS.ASSIGNMENTS_IDLE
        : REF_CACHE_TAGS.ASSIGNMENTS_NORMAL,
    ])

    return {
      success: true,
      data: { floor_ids: distinctIds, entry_type },
    }
  } catch (err: any) {
    console.error('Error updating needle floors:', err)
    return {
      success: false,
      error: err.message || 'Failed to update floors.',
    }
  }
}

/**
 * Inline update a specific cell/property of a needle master item.
 */
export async function inlineUpdateNeedleCellAction(params: {
  item_id: string
  field: string
  value: any
  needle_group: NeedleGroup
}): Promise<ActionResult<{ updatedRow?: Partial<NeedleRowItem> }>> {
  const actor = await requireActiveAccount()
  const permKey =
    params.needle_group === 'ideal_needle'
      ? 'needle_management.ideal_needle.edit'
      : 'needle_management.needle.edit'

  const canEdit = await actorHasPerm(actor, permKey)

  if (!canEdit) {
    return {
      success: false,
      error: 'You do not have permission to modify needle master data.',
    }
  }

  const catalog = getNeedleCatalog(params.needle_group)
  const admin = getAdminClient()
  const { item_id, field, value, needle_group } = params

  try {
    const allowedFields = [
      'description_item',
      'item_code',
      'tac_inventory_item_code',
      'needle_type',
      'size_dia',
      'brand',
      'unit_price_bdt',
      'unit_price_usd',
      'active',
    ]

    if (!allowedFields.includes(field)) {
      return { success: false, error: `Invalid field "${field}".` }
    }

    let formattedVal: any = value
    if (field === 'unit_price_bdt' || field === 'unit_price_usd') {
      formattedVal = value == null || value === '' ? null : Number(value)
      if (formattedVal !== null && (!Number.isFinite(formattedVal) || formattedVal < 0)) {
        return { success: false, error: 'Price must be a non-negative number.' }
      }
    } else if (field === 'item_code') {
      formattedVal = String(value).trim().toUpperCase()
    } else if (field === 'active') {
      formattedVal = Boolean(value)
    } else if (typeof value === 'string') {
      formattedVal = value.trim()
    }

    if (field === 'item_code' && !formattedVal.startsWith(catalog.prefix)) {
      return { success: false, error: `${catalog.label} item codes must start with ${catalog.prefix}.` }
    }

    if ((field === 'size_dia' || field === 'tac_inventory_item_code') && formattedVal === '') formattedVal = null
    const { data: oldItem, error: oldError } = await admin
      .from(catalog.items)
      .select('*')
      .eq('id', item_id)
      .maybeSingle()

    if (oldError) throw oldError
    if (!oldItem) throw new Error('Needle not found in this catalog.')

    const { error: itemUpdateErr } = await admin
      .from(catalog.items)
      .update({
        [field]: formattedVal,
        updated_at: new Date().toISOString(),
      })
      .eq('id', item_id)

    if (itemUpdateErr) throw itemUpdateErr

    await createAuditLog({
      actorUserId: actor.profile.id,
      eventType:
        needle_group === 'ideal_needle' ? 'IDEAL_NEEDLE_UPDATED' : 'NEEDLE_UPDATED',
      entityType: catalog.items,
      entityId: item_id,
      oldData: oldItem ? { [field]: oldItem[field] } : undefined,
      newData: { [field]: formattedVal },
      metadata: { field, value: formattedVal, needle_group },
    })

    revalidateReferenceTags([
      needle_group === 'ideal_needle'
        ? REF_CACHE_TAGS.NEEDLES_IDLE
        : REF_CACHE_TAGS.NEEDLES_NORMAL,
    ])

    return {
      success: true,
      data: { updatedRow: { [field]: field === 'size_dia' ? formattedVal ?? '' : formattedVal } },
    }
  } catch (err: any) {
    console.error('Error updating needle cell:', err)
    return {
      success: false,
      error: err.message || 'Failed to update record.',
    }
  }
}

/**
 * Create a new needle item and immediately connect it with the selected floors for the active group.
 */
export async function createNeedleAction(payload: {
  description_item: string
  item_code: string
  tac_inventory_item_code?: string | null
  needle_type: string
  size_dia: string
  brand: string
  unit_price_bdt: number | null
  unit_price_usd: number | null
  floor_ids?: string[]
  new_floor_ids?: string[]
  running_floor_ids?: string[]
  needle_group: NeedleGroup
  active?: boolean
}): Promise<ActionResult<NeedleRowItem>> {
  const actor = await requireActiveAccount()
  const permKey =
    payload.needle_group === 'ideal_needle'
      ? 'needle_management.ideal_needle.create'
      : 'needle_management.needle.create'

  const canCreate = await actorHasPerm(actor, permKey)

  if (!canCreate) {
    return {
      success: false,
      error: 'You do not have permission to create needle records.',
    }
  }

  const parsed = NeedleItemSchema.safeParse(payload)
  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed. Please review inputs.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    }
  }

  const {
    description_item,
    item_code,
    tac_inventory_item_code,
    needle_type,
    size_dia,
    brand,
    unit_price_bdt,
    unit_price_usd,
    floor_ids = [],
    new_floor_ids = [],
    running_floor_ids = [],
    needle_group,
    active,
  } = parsed.data

  const catalog = getNeedleCatalog(needle_group)
  if (!item_code.startsWith(catalog.prefix)) {
    const error = `${catalog.label} item codes must start with ${catalog.prefix}.`
    return { success: false, error, fieldErrors: { item_code: [error] } }
  }
  const admin = getAdminClient()

  try {
    const { data: newItem, error: insErr } = await admin
      .from(catalog.items)
      .insert({
        description_item,
        item_code,
        tac_inventory_item_code: tac_inventory_item_code || null,
        needle_type,
        size_dia,
        brand,
        unit_price_bdt,
        unit_price_usd,
        active: active ?? true,
      })
      .select('*')
      .single()

    if (insErr || !newItem) throw insErr || new Error('Failed to create needle master item')
    const itemId = newItem.id

    if (needle_group === 'needle') {
      const distinctNew = Array.from(new Set(new_floor_ids.length > 0 ? new_floor_ids : floor_ids))
      const distinctRunning = Array.from(new Set(running_floor_ids.length > 0 ? running_floor_ids : floor_ids))

      const toInsert: any[] = []
      distinctNew.forEach((fId) => toInsert.push({ needle_item_id: itemId, floor_id: fId, entry_type: 'new' }))
      distinctRunning.forEach((fId) => toInsert.push({ needle_item_id: itemId, floor_id: fId, entry_type: 'running' }))

      if (toInsert.length > 0) {
        const { error: assignErr } = await admin.from(catalog.assignments).insert(toInsert)
        if (assignErr && (assignErr.code === '42703' || assignErr.message?.includes('entry_type'))) {
          // Fallback if entry_type column does not exist
          const fallbackIns = Array.from(new Set([...distinctNew, ...distinctRunning])).map((fId) => ({
            needle_item_id: itemId,
            floor_id: fId,
          }))
          await admin.from(catalog.assignments).insert(fallbackIns)
        }
      }
    } else {
      if (floor_ids.length > 0) {
        const { error } = await admin.rpc(catalog.setFloorsRpc, { p_item_id: itemId, p_floor_ids: floor_ids })
        if (error) {
          const { error: cleanupError } = await admin.from(catalog.items).delete().eq('id', itemId)
          if (cleanupError) throw new Error('Needle created, but floor assignment failed. Reload and assign its floors.')
          throw error
        }
      }
    }

    await createAuditLog({
      actorUserId: actor.profile.id,
      eventType:
        needle_group === 'ideal_needle' ? 'IDEAL_NEEDLE_CREATED' : 'NEEDLE_CREATED',
      entityType: catalog.items,
      entityId: itemId,
      newData: {
        item_code,
        needle_type,
        size_dia,
        brand,
        floor_ids,
        new_floor_ids,
        running_floor_ids,
        needle_group,
      },
    })

    const newRow: NeedleRowItem = {
      id: itemId,
      item_id: itemId,
      description_item,
      item_code,
      tac_inventory_item_code: tac_inventory_item_code || null,
      needle_type,
      size_dia,
      brand,
      unit_price_bdt,
      unit_price_usd,
      active: active ?? true,
      floor_ids: Array.from(new Set([...new_floor_ids, ...running_floor_ids, ...floor_ids])),
      new_floor_ids,
      running_floor_ids,
      needle_group,
    }

    revalidateReferenceTags(
      needle_group === 'ideal_needle'
        ? [REF_CACHE_TAGS.NEEDLES_IDLE, REF_CACHE_TAGS.ASSIGNMENTS_IDLE]
        : [REF_CACHE_TAGS.NEEDLES_NORMAL, REF_CACHE_TAGS.ASSIGNMENTS_NORMAL]
    )

    revalidatePath(
      needle_group === 'ideal_needle'
        ? '/needle-management/idle-needle'
        : '/needle-management/needle'
    )

    return {
      success: true,
      data: newRow,
      message: 'Needle created successfully.',
    }
  } catch (err: any) {
    console.error('Error creating needle:', err)
    return {
      success: false,
      error: err.message || 'Failed to create needle.',
    }
  }
}

/**
 * Delete a needle item master record.
 */
export async function deleteNeedleAction(params: {
  item_id: string
  needle_group: NeedleGroup
}): Promise<ActionResult> {
  const actor = await requireActiveAccount()
  const permKey =
    params.needle_group === 'ideal_needle'
      ? 'needle_management.ideal_needle.delete'
      : 'needle_management.needle.delete'

  const canDelete = await actorHasPerm(actor, permKey)

  if (!canDelete) {
    return {
      success: false,
      error: 'You do not have permission to delete needle records.',
    }
  }

  const catalog = getNeedleCatalog(params.needle_group)
  const admin = getAdminClient()
  const { item_id, needle_group } = params

  try {
    const { data: deleted, error } = await admin.from(catalog.items).delete().eq('id', item_id).select('id').maybeSingle()
    if (error) throw error
    if (!deleted) throw new Error('Needle not found in this catalog.')
    await createAuditLog({
      actorUserId: actor.profile.id,
      eventType:
        needle_group === 'ideal_needle' ? 'IDEAL_NEEDLE_DELETED' : 'NEEDLE_DELETED',
      entityType: catalog.items,
      entityId: item_id,
      oldData: { item_id, needle_group },
    })

    revalidateReferenceTags(
      needle_group === 'ideal_needle'
        ? [REF_CACHE_TAGS.NEEDLES_IDLE, REF_CACHE_TAGS.ASSIGNMENTS_IDLE]
        : [REF_CACHE_TAGS.NEEDLES_NORMAL, REF_CACHE_TAGS.ASSIGNMENTS_NORMAL]
    )

    revalidatePath(
      needle_group === 'ideal_needle'
        ? '/needle-management/idle-needle'
        : '/needle-management/needle'
    )

    return {
      success: true,
      message: 'Needle record deleted successfully.',
    }
  } catch (err: any) {
    console.error('Error deleting needle:', err)
    return {
      success: false,
      error: err.message || 'Failed to remove needle record.',
    }
  }
}
