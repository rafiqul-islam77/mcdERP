'use client'

import * as React from 'react'
import {
  Network,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  Save,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { OrganogramChart } from '@/components/organogram/organogram-chart'
import {
  DEFAULT_ORGANOGRAM_GENERAL_SETTINGS,
  validateOrganogramHierarchyConfig,
  wouldCreateHierarchyCycle,
} from '@/lib/organogram/hierarchy'
import type {
  OrganogramGeneralSettings,
  OrganogramPagePayload,
  OrganogramRoleNodeConfig,
  OrganogramRoleOption,
} from '@/lib/organogram/types'
import {
  getOrganogramPreviewDataAction,
  saveOrganogramSettingsAction,
} from '@/app/actions/system-settings'

interface OrganogramSettingsSectionProps {
  initialGeneral: OrganogramGeneralSettings
  initialHierarchy: OrganogramRoleNodeConfig[]
  roles: OrganogramRoleOption[]
  canEdit: boolean
}

function cloneHierarchy(items: OrganogramRoleNodeConfig[]): OrganogramRoleNodeConfig[] {
  return items.map((item) => ({ ...item }))
}

export function OrganogramSettingsSection({
  initialGeneral,
  initialHierarchy,
  roles,
  canEdit,
}: OrganogramSettingsSectionProps) {
  const [savedGeneral, setSavedGeneral] = React.useState<OrganogramGeneralSettings>(initialGeneral)
  const [savedHierarchy, setSavedHierarchy] = React.useState<OrganogramRoleNodeConfig[]>(() =>
    cloneHierarchy(initialHierarchy)
  )

  const [general, setGeneral] = React.useState<OrganogramGeneralSettings>(initialGeneral)
  const [hierarchy, setHierarchy] = React.useState<OrganogramRoleNodeConfig[]>(() =>
    cloneHierarchy(initialHierarchy)
  )

  // Add-row state
  const [newRoleId, setNewRoleId] = React.useState<string>('')
  const [newDisplayLabel, setNewDisplayLabel] = React.useState<string>('')
  const [newParentRoleId, setNewParentRoleId] = React.useState<string>('')
  const [newDisplayOrder, setNewDisplayOrder] = React.useState<number>(() => {
    const maxOrder = initialHierarchy.reduce((m, item) => Math.max(m, item.displayOrder), 0)
    return maxOrder + 1
  })
  const [newVisible, setNewVisible] = React.useState<boolean>(true)

  const [saving, setSaving] = React.useState(false)
  const [previewLoading, setPreviewLoading] = React.useState(false)
  const [previewData, setPreviewData] = React.useState<OrganogramPagePayload | null>(null)
  const [isPreviewOpen, setIsPreviewOpen] = React.useState(false)
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null)

  const roleMap = React.useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles])
  const configuredRoleIds = React.useMemo(
    () => new Set(hierarchy.map((item) => item.roleId)),
    [hierarchy]
  )
  const availableRolesToAdd = React.useMemo(
    () => roles.filter((r) => !configuredRoleIds.has(r.id)),
    [roles, configuredRoleIds]
  )

  const isDirty = React.useMemo(() => {
    return (
      JSON.stringify(general) !== JSON.stringify(savedGeneral) ||
      JSON.stringify(hierarchy) !== JSON.stringify(savedHierarchy)
    )
  }, [general, savedGeneral, hierarchy, savedHierarchy])

  const liveValidation = React.useMemo(
    () => validateOrganogramHierarchyConfig(hierarchy),
    [hierarchy]
  )

  const handleSelectNewRole = (roleId: string) => {
    setNewRoleId(roleId)
    const matched = roleMap.get(roleId)
    setNewDisplayLabel(matched ? matched.name : '')
    const maxOrder = hierarchy.reduce((m, item) => Math.max(m, item.displayOrder), 0)
    setNewDisplayOrder(maxOrder + 1)
  }

  const handleAddRoleNode = () => {
    if (!canEdit) return
    setErrorMessage(null)
    setSuccessMessage(null)

    if (!newRoleId) {
      setErrorMessage('Please select a role to add to the Organogram hierarchy.')
      return
    }
    if (configuredRoleIds.has(newRoleId)) {
      setErrorMessage('That role is already included in the Organogram hierarchy.')
      return
    }

    const roleName = roleMap.get(newRoleId)?.name || ''
    const displayLabel = newDisplayLabel.trim() || roleName
    if (!displayLabel) {
      setErrorMessage('Display label is required.')
      return
    }

    const parentRoleId = newParentRoleId ? newParentRoleId : null
    const nextNode: OrganogramRoleNodeConfig = {
      roleId: newRoleId,
      displayLabel,
      parentRoleId,
      displayOrder: Math.max(0, Math.floor(Number(newDisplayOrder) || 1)),
      visible: newVisible,
    }

    const nextList = [...hierarchy, nextNode].sort((a, b) => {
      if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder
      return a.displayLabel.localeCompare(b.displayLabel)
    })

    setHierarchy(nextList)
    setNewRoleId('')
    setNewDisplayLabel('')
    setNewParentRoleId('')
    setNewDisplayOrder(nextList.reduce((m, item) => Math.max(m, item.displayOrder), 0) + 1)
    setNewVisible(true)
  }

  const updateNode = (roleId: string, patch: Partial<OrganogramRoleNodeConfig>) => {
    if (!canEdit) return
    setErrorMessage(null)
    setSuccessMessage(null)

    setHierarchy((prev) =>
      prev.map((node) => {
        if (node.roleId !== roleId) return node
        return { ...node, ...patch }
      })
    )
  }

  const removeNode = (roleId: string) => {
    if (!canEdit) return
    setErrorMessage(null)
    setSuccessMessage(null)

    setHierarchy((prev) =>
      prev
        .filter((node) => node.roleId !== roleId)
        .map((node) => (node.parentRoleId === roleId ? { ...node, parentRoleId: null } : node))
    )
  }

  const moveNode = (index: number, direction: -1 | 1) => {
    if (!canEdit) return
    const targetIdx = index + direction
    if (targetIdx < 0 || targetIdx >= hierarchy.length) return

    setErrorMessage(null)
    setSuccessMessage(null)

    setHierarchy((prev) => {
      const copy = cloneHierarchy(prev)
      const [moved] = copy.splice(index, 1)
      copy.splice(targetIdx, 0, moved)
      return copy.map((item, idx) => ({ ...item, displayOrder: idx + 1 }))
    })
  }

  const handleCancelChanges = () => {
    setGeneral(savedGeneral)
    setHierarchy(cloneHierarchy(savedHierarchy))
    setErrorMessage(null)
    setSuccessMessage(null)
  }

  const handlePreview = async () => {
    setErrorMessage(null)
    if (!liveValidation.valid) {
      setErrorMessage(liveValidation.errors[0] || 'Fix hierarchy errors before previewing.')
      return
    }

    setPreviewLoading(true)
    try {
      const res = await getOrganogramPreviewDataAction({
        general: {
          ...general,
          title: general.title.trim() || DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.title,
        },
        hierarchy,
      })

      if (!res.success || !res.data) {
        setErrorMessage(res.error || 'Failed to generate Organogram preview.')
        return
      }

      setPreviewData(res.data)
      setIsPreviewOpen(true)
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to load preview.')
    } finally {
      setPreviewLoading(false)
    }
  }

  const handleSave = async () => {
    if (!canEdit) return
    setErrorMessage(null)
    setSuccessMessage(null)

    if (!general.title.trim()) {
      setErrorMessage('Organogram Title cannot be empty.')
      return
    }

    if (!liveValidation.valid) {
      setErrorMessage(liveValidation.errors[0] || 'Please fix the invalid hierarchy configuration.')
      return
    }

    setSaving(true)
    try {
      const res = await saveOrganogramSettingsAction({
        general,
        hierarchy,
      })

      if (!res.success || !res.data) {
        setErrorMessage(res.error || 'Failed to save Organogram settings.')
        return
      }

      setSavedGeneral(res.data.general)
      setSavedHierarchy(cloneHierarchy(res.data.hierarchy))
      setGeneral(res.data.general)
      setHierarchy(cloneHierarchy(res.data.hierarchy))
      setSuccessMessage('Organogram settings saved and synchronized successfully.')

      try {
        const bc = new BroadcastChannel('gms-erp-system-settings')
        bc.postMessage({ type: 'organogram-settings-updated' })
        bc.close()
      } catch {
        // Ignore BroadcastChannel unavailability
      }

      setTimeout(() => setSuccessMessage(null), 4500)
    } catch (err: any) {
      setErrorMessage(err?.message || 'An unexpected error occurred while saving Organogram settings.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <section className="bg-surface border border-surface-border rounded-erp shadow-sm overflow-hidden">
        {/* Card Header */}
        <div className="p-4 bg-slate-50/60 dark:bg-slate-800/40 border-b border-surface-border flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink flex items-center gap-2">
              <Network className="w-4 h-4 text-brand" />
              <span>Organogram Settings</span>
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Configure the Organogram heading, employee card metadata toggles, and role-based reporting hierarchy.
            </p>
          </div>
          {isDirty && (
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              Unsaved changes
            </span>
          )}
        </div>

        <div className="p-6 space-y-6">
          {/* Status Messages */}
          {errorMessage && (
            <div className="p-3 rounded-erp bg-danger/10 border border-danger/30 text-danger text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="opacity-70 hover:opacity-100"
                aria-label="Dismiss error"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {successMessage && (
            <div className="p-3 rounded-erp bg-success/10 border border-success/30 text-success text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* General Organogram Settings */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
              General Display Settings
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="organogram_title" className="block text-xs font-semibold text-ink">
                  Organogram Title <span className="text-danger">*</span>
                </label>
                <input
                  id="organogram_title"
                  type="text"
                  maxLength={100}
                  disabled={!canEdit || saving}
                  value={general.title}
                  onChange={(e) => setGeneral((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="MCD Department Organogram"
                  className="w-full text-xs font-medium px-3 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="organogram_subtitle" className="block text-xs font-semibold text-ink">
                  Organogram Subtitle
                </label>
                <input
                  id="organogram_subtitle"
                  type="text"
                  maxLength={160}
                  disabled={!canEdit || saving}
                  value={general.subtitle}
                  onChange={(e) => setGeneral((prev) => ({ ...prev, subtitle: e.target.value }))}
                  placeholder="Role-Based Organizational Structure"
                  className="w-full text-xs font-medium px-3 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="organogram_department" className="block text-xs font-semibold text-ink">
                  Department Name
                </label>
                <input
                  id="organogram_department"
                  type="text"
                  maxLength={100}
                  disabled={!canEdit || saving}
                  value={general.departmentName}
                  onChange={(e) =>
                    setGeneral((prev) => ({ ...prev, departmentName: e.target.value }))
                  }
                  placeholder="MCD Department"
                  className="w-full text-xs font-medium px-3 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <label className="flex items-center gap-2.5 p-2.5 rounded-erp border border-surface-border bg-slate-50/60 dark:bg-slate-900/40 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={!canEdit || saving}
                  checked={general.showEmployeeId}
                  onChange={(e) =>
                    setGeneral((prev) => ({ ...prev, showEmployeeId: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-surface-border text-brand focus:ring-brand"
                />
                <span className="text-xs font-medium text-ink">Show Employee ID</span>
              </label>

              <label className="flex items-center gap-2.5 p-2.5 rounded-erp border border-surface-border bg-slate-50/60 dark:bg-slate-900/40 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={!canEdit || saving}
                  checked={general.showDesignation}
                  onChange={(e) =>
                    setGeneral((prev) => ({ ...prev, showDesignation: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-surface-border text-brand focus:ring-brand"
                />
                <span className="text-xs font-medium text-ink">Show Designation</span>
              </label>

              <label className="flex items-center gap-2.5 p-2.5 rounded-erp border border-surface-border bg-slate-50/60 dark:bg-slate-900/40 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={!canEdit || saving}
                  checked={general.showDepartment}
                  onChange={(e) =>
                    setGeneral((prev) => ({ ...prev, showDepartment: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-surface-border text-brand focus:ring-brand"
                />
                <span className="text-xs font-medium text-ink">Show Department</span>
              </label>
            </div>
          </div>

          <hr className="border-surface-border" />

          {/* Role Hierarchy Configuration */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                  Role Hierarchy Configuration
                </h3>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  Select system roles, set parent relationships, customize display labels (without renaming roles), and control order &amp; visibility.
                </p>
              </div>
              <span className="text-[11px] font-medium text-ink-muted">
                {hierarchy.length} role{hierarchy.length === 1 ? '' : 's'} configured
              </span>
            </div>

            {!liveValidation.valid && (
              <div className="p-3 rounded-erp bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-1">
                <p className="font-semibold">Hierarchy Validation Notice:</p>
                <ul className="list-disc list-inside space-y-0.5">
                  {liveValidation.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Add Role Bar */}
            {canEdit && (
              <div className="p-3.5 rounded-erp border border-surface-border bg-slate-50/70 dark:bg-slate-900/50 space-y-3">
                <p className="text-xs font-semibold text-ink">Add Role to Hierarchy</p>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-3 space-y-1">
                    <label className="block text-[11px] font-medium text-ink-muted">System Role</label>
                    <select
                      value={newRoleId}
                      disabled={saving || availableRolesToAdd.length === 0}
                      onChange={(e) => handleSelectNewRole(e.target.value)}
                      className="w-full text-xs px-2.5 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                    >
                      <option value="">
                        {availableRolesToAdd.length === 0
                          ? 'All active roles added'
                          : 'Select role...'}
                      </option>
                      {availableRolesToAdd.map((role) => (
                        <option key={role.id} value={role.id}>
                          {role.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-3 space-y-1">
                    <label className="block text-[11px] font-medium text-ink-muted">
                      Display Label
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      disabled={saving || !newRoleId}
                      value={newDisplayLabel}
                      onChange={(e) => setNewDisplayLabel(e.target.value)}
                      placeholder="Custom heading..."
                      className="w-full text-xs px-2.5 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                    />
                  </div>

                  <div className="sm:col-span-3 space-y-1">
                    <label className="block text-[11px] font-medium text-ink-muted">
                      Parent Role
                    </label>
                    <select
                      value={newParentRoleId}
                      disabled={saving || !newRoleId}
                      onChange={(e) => setNewParentRoleId(e.target.value)}
                      className="w-full text-xs px-2.5 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                    >
                      <option value="">None (Top Level)</option>
                      {hierarchy.map((item) => (
                        <option key={item.roleId} value={item.roleId}>
                          {item.displayLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-1 space-y-1">
                    <label className="block text-[11px] font-medium text-ink-muted">Order</label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      disabled={saving || !newRoleId}
                      value={newDisplayOrder}
                      onChange={(e) =>
                        setNewDisplayOrder(Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                      }
                      className="w-full text-xs font-mono px-2 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                    />
                  </div>

                  <div className="sm:col-span-2 flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-ink cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={newVisible}
                        disabled={saving || !newRoleId}
                        onChange={(e) => setNewVisible(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-surface-border text-brand"
                      />
                      <span>Visible</span>
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      disabled={saving || !newRoleId}
                      onClick={handleAddRoleNode}
                      className="ml-auto h-8 px-3 text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Configured Hierarchy Table */}
            {hierarchy.length === 0 ? (
              <div className="p-6 rounded-erp border border-dashed border-surface-border text-center text-xs text-ink-muted">
                No roles configured in the Organogram yet. Select a role above to build your organizational tree.
              </div>
            ) : (
              <div className="overflow-x-auto border border-surface-border rounded-erp">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="bg-surface-muted border-b border-surface-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="px-3 py-2.5">Role</th>
                      <th className="px-3 py-2.5">Display Label</th>
                      <th className="px-3 py-2.5">Parent Role</th>
                      <th className="px-3 py-2.5 w-20">Order</th>
                      <th className="px-3 py-2.5 w-24 text-center">Visibility</th>
                      {canEdit && <th className="px-3 py-2.5 w-28 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-border text-xs">
                    {hierarchy.map((node, idx) => {
                      const matchedRole = roleMap.get(node.roleId)
                      const isMissingRole = !matchedRole

                      return (
                        <tr
                          key={node.roleId}
                          className={`${!node.visible ? 'bg-slate-50/80 dark:bg-slate-900/40 opacity-75' : ''}`}
                        >
                          <td className="px-3 py-2.5 align-middle">
                            <div className="flex flex-col">
                              <span className="font-semibold text-ink">
                                {matchedRole ? matchedRole.name : 'Inactive / Deleted Role'}
                              </span>
                              {isMissingRole && (
                                <span className="text-[10px] text-danger font-medium">
                                  Remove or replace
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-2.5 align-middle">
                            <input
                              type="text"
                              maxLength={80}
                              disabled={!canEdit || saving}
                              value={node.displayLabel}
                              onChange={(e) =>
                                updateNode(node.roleId, { displayLabel: e.target.value })
                              }
                              className="w-full min-w-[140px] text-xs px-2.5 py-1.5 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                            />
                          </td>

                          <td className="px-3 py-2.5 align-middle">
                            <select
                              value={node.parentRoleId ?? ''}
                              disabled={!canEdit || saving}
                              onChange={(e) =>
                                updateNode(node.roleId, {
                                  parentRoleId: e.target.value ? e.target.value : null,
                                })
                              }
                              className="w-full min-w-[150px] text-xs px-2.5 py-1.5 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                            >
                              <option value="">None (Top Level)</option>
                              {hierarchy
                                .filter((candidate) => candidate.roleId !== node.roleId)
                                .map((candidate) => {
                                  const createsCycle = wouldCreateHierarchyCycle(
                                    hierarchy,
                                    node.roleId,
                                    candidate.roleId
                                  )
                                  return (
                                    <option
                                      key={candidate.roleId}
                                      value={candidate.roleId}
                                      disabled={createsCycle}
                                    >
                                      {candidate.displayLabel}
                                      {createsCycle ? ' (creates cycle)' : ''}
                                    </option>
                                  )
                                })}
                            </select>
                          </td>

                          <td className="px-3 py-2.5 align-middle">
                            <input
                              type="number"
                              min={0}
                              step={1}
                              disabled={!canEdit || saving}
                              value={node.displayOrder}
                              onChange={(e) =>
                                updateNode(node.roleId, {
                                  displayOrder: Math.max(
                                    0,
                                    parseInt(e.target.value || '0', 10) || 0
                                  ),
                                })
                              }
                              className="w-16 text-xs font-mono px-2 py-1.5 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                            />
                          </td>

                          <td className="px-3 py-2.5 align-middle text-center">
                            <button
                              type="button"
                              disabled={!canEdit || saving}
                              onClick={() => updateNode(node.roleId, { visible: !node.visible })}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                                node.visible
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                                  : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                              } disabled:opacity-60`}
                            >
                              {node.visible ? (
                                <>
                                  <Eye className="w-3 h-3" />
                                  <span>Visible</span>
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3 h-3" />
                                  <span>Hidden</span>
                                </>
                              )}
                            </button>
                          </td>

                          {canEdit && (
                            <td className="px-3 py-2.5 align-middle">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  disabled={saving || idx === 0}
                                  onClick={() => moveNode(idx, -1)}
                                  title="Move Up"
                                  aria-label={`Move ${node.displayLabel} up`}
                                  className="p-1.5 rounded hover:bg-surface-muted text-ink-muted hover:text-ink disabled:opacity-35"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={saving || idx === hierarchy.length - 1}
                                  onClick={() => moveNode(idx, 1)}
                                  title="Move Down"
                                  aria-label={`Move ${node.displayLabel} down`}
                                  className="p-1.5 rounded hover:bg-surface-muted text-ink-muted hover:text-ink disabled:opacity-35"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => removeNode(node.roleId)}
                                  title="Remove from Organogram"
                                  aria-label={`Remove ${node.displayLabel}`}
                                  className="p-1.5 rounded hover:bg-danger/10 text-danger/80 hover:text-danger disabled:opacity-35"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 bg-slate-50/60 dark:bg-slate-800/40 border-t border-surface-border flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handlePreview}
            loading={previewLoading}
            loadingText="Generating Preview..."
            disabled={saving || !liveValidation.valid}
            className="text-xs font-semibold"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview Organogram</span>
          </Button>

          {canEdit && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCancelChanges}
                disabled={saving || !isDirty}
                className="text-xs font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSave}
                disabled={saving || !liveValidation.valid}
                loading={saving}
                loadingText="Saving..."
                className="px-5 text-xs font-semibold"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Organogram Settings</span>
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* Live Preview Modal */}
      <Modal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        title="Organogram Live Preview"
        maxWidth="xl"
      >
        <div className="space-y-4">
          <p className="text-xs text-ink-muted">
            Previewing with your current unsaved layout settings and live active employee records. Click{' '}
            <span className="font-semibold text-ink">Save Organogram Settings</span> to publish changes.
          </p>
          {previewData && (
            <OrganogramChart
              general={previewData.general}
              tree={previewData.tree}
              isPreview={true}
            />
          )}
        </div>
      </Modal>
    </>
  )
}
