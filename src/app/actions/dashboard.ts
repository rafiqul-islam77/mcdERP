'use server'

import { requireActiveAccount } from '@/lib/auth'
import { requireActorPermission } from '@/lib/permissions'
import { getAuthorizedContextAction } from '@/app/actions/daily-entry'
import {
  getDashboardData,
  getDashboardFacilitySettings,
} from '@/lib/dashboard/dashboard-data-service'
import type { ActionResult } from '@/types'
import type {
  DashboardData,
  DashboardFilters,
  FacilityKPIData,
} from '@/lib/dashboard/dashboard-types'

/**
 * Server action to load the complete aggregated dashboard dataset.
 *
 * Enforces:
 * 1. Active user account requirement
 * 2. 'dashboard.view' permission check
 * 3. Scope constraints based on authorized floors and categories
 */
export async function getDashboardDataAction(
  filters: DashboardFilters
): Promise<ActionResult<DashboardData>> {
  try {
    const actor = await requireActiveAccount()
    await requireActorPermission(actor, 'dashboard.view')

    // Retrieve authoritative context for current user (Dashboard does not require all active floors)
    const contextRes = await getAuthorizedContextAction(actor, { includeAllActiveFloors: false })
    if (!contextRes.success || !contextRes.data) {
      return {
        success: false,
        error: contextRes.error || 'Failed to determine authorized floors.',
      }
    }

    const { floors: authorizedFloors, allowedCategories } = contextRes.data

    const data = await getDashboardData(
      filters,
      actor,
      authorizedFloors,
      allowedCategories
    )

    return {
      success: true,
      data,
    }
  } catch (err: any) {
    console.error('[getDashboardDataAction] error:', err)
    return {
      success: false,
      error: err.message || 'An unexpected error occurred while loading dashboard data.',
    }
  }
}

/**
 * Lightweight server action to refresh only Dashboard General Information
 * (Total Needle Booth & Total Manpower) without reloading charts/transactions.
 */
export async function getDashboardFacilityKpisAction(): Promise<ActionResult<FacilityKPIData>> {
  try {
    const actor = await requireActiveAccount()
    await requireActorPermission(actor, 'dashboard.view')

    const facilityKpis = await getDashboardFacilitySettings()
    return {
      success: true,
      data: facilityKpis,
    }
  } catch (err: any) {
    console.error('[getDashboardFacilityKpisAction] error:', err)
    return {
      success: false,
      error: err.message || 'Failed to refresh dashboard general settings.',
    }
  }
}
