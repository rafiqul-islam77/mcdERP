'use client'

import React from 'react'
import Link from 'next/link'
import {
  Tv,
  Save,
  RotateCcw,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  Clock,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { saveDigitalDisplaySettingsAction } from '@/app/actions/system-settings'
import {
  DEFAULT_DIGITAL_DISPLAY_SETTINGS,
  DIGITAL_DISPLAY_THEME_OPTIONS,
} from '@/lib/digital-display/display-settings'
import type {
  DigitalDisplaySettings,
  DigitalDisplayTheme,
} from '@/lib/digital-display/display-types'

interface DigitalDisplaySettingsSectionProps {
  initialSettings: DigitalDisplaySettings
  canEdit: boolean
}

export function DigitalDisplaySettingsSection({
  initialSettings,
  canEdit,
}: DigitalDisplaySettingsSectionProps) {
  const [settings, setSettings] = React.useState<DigitalDisplaySettings>(initialSettings)
  const [savedSettings, setSavedSettings] =
    React.useState<DigitalDisplaySettings>(initialSettings)
  const [saving, setSaving] = React.useState(false)
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null)

  const totalCycleSeconds = React.useMemo(() => {
    return (
      settings.screen1Duration +
      settings.screen2Duration +
      settings.screen3Duration +
      (settings.showOrganogram ? settings.screen4Duration : 0)
    )
  }, [settings])

  const isDirty = React.useMemo(() => {
    return JSON.stringify(settings) !== JSON.stringify(savedSettings)
  }, [settings, savedSettings])

  const updateDuration = (
    field:
      | 'screen1Duration'
      | 'screen2Duration'
      | 'screen3Duration'
      | 'screen4Duration'
      | 'refreshInterval',
    rawVal: string
  ) => {
    const cleaned = rawVal.replace(/[^\d]/g, '')
    const parsed = cleaned === '' ? 0 : parseInt(cleaned, 10)
    setSettings((prev) => ({
      ...prev,
      [field]: Number.isFinite(parsed) ? parsed : 0,
    }))
  }

  const handleResetDefaults = () => {
    if (!canEdit || saving) return
    setSettings(DEFAULT_DIGITAL_DISPLAY_SETTINGS)
    setErrorMessage(null)
    setSuccessMessage(null)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canEdit) return

    setSaving(true)
    setErrorMessage(null)
    setSuccessMessage(null)

    try {
      const res = await saveDigitalDisplaySettingsAction(settings)
      if (!res.success || !res.data) {
        setErrorMessage(res.error || 'Failed to save Digital Display settings.')
      } else {
        setSettings(res.data)
        setSavedSettings(res.data)
        setSuccessMessage(
          'Digital Display settings saved successfully and logged in audit trail.'
        )
        try {
          const bc = new BroadcastChannel('gms-erp-system-settings')
          bc.postMessage({ type: 'digital-display-settings-updated' })
          bc.close()
        } catch {
          // BroadcastChannel unsupported
        }
        setTimeout(() => setSuccessMessage(null), 4000)
      }
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'An unexpected error occurred.'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={handleSave}
      className="bg-surface border border-surface-border rounded-erp shadow-sm overflow-hidden"
    >
      <div className="p-4 bg-slate-50/60 dark:bg-slate-800/40 border-b border-surface-border flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-ink flex items-center gap-2">
            <Tv className="w-4 h-4 text-brand" />
            <span>Digital Display Settings</span>
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Configure the 57-inch TV Digital Display Board rotation timing, refresh cadence, visual theme, and screen visibility.
          </p>
        </div>

        <Link
          href="/digital-display"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-erp text-xs font-semibold border border-surface-border bg-white text-ink hover:bg-slate-50 transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5 text-brand" />
          <span>Open TV Board</span>
        </Link>
      </div>

      <div className="p-6 space-y-6">
        {errorMessage && (
          <div className="p-3 rounded-erp bg-danger/10 border border-danger/30 text-danger text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="p-3 rounded-erp bg-success/10 border border-success/30 text-success text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* General Settings */}
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-surface-border pb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
              General Configuration
            </h3>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enabled}
                disabled={!canEdit || saving}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, enabled: e.target.checked }))
                }
                className="w-4 h-4 rounded border-surface-border text-brand focus:ring-brand"
              />
              <span>Enable Digital Display</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="digital_display_title"
                className="block text-xs font-semibold text-ink"
              >
                Display Title <span className="text-danger">*</span>
              </label>
              <input
                id="digital_display_title"
                type="text"
                maxLength={80}
                required
                disabled={!canEdit || saving}
                value={settings.title}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="DIGITAL DISPLAY BOARD"
                className="w-full text-xs font-semibold px-3 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="digital_display_theme"
                className="block text-xs font-semibold text-ink"
              >
                Display Theme
              </label>
              <select
                id="digital_display_theme"
                disabled={!canEdit || saving}
                value={settings.theme}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    theme: e.target.value as DigitalDisplayTheme,
                  }))
                }
                className="w-full text-xs font-semibold px-3 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
              >
                {DIGITAL_DISPLAY_THEME_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Screen Rotation */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-border pb-2">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                Screen Rotation Timing
              </h3>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                <Clock className="w-3 h-3" />
                <span>Total Cycle: {totalCycleSeconds}s</span>
              </span>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoRotate}
                disabled={!canEdit || saving}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    autoRotate: e.target.checked,
                  }))
                }
                className="w-4 h-4 rounded border-surface-border text-brand focus:ring-brand"
              />
              <span>Enable Automatic Rotation</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="dd_screen1"
                className="block text-xs font-semibold text-ink"
              >
                Screen 1 (Operations)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="dd_screen1"
                  type="number"
                  min={5}
                  max={300}
                  step={1}
                  disabled={!canEdit || saving}
                  value={settings.screen1Duration}
                  onChange={(e) => updateDuration('screen1Duration', e.target.value)}
                  className="w-full text-xs font-mono font-semibold px-3 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                />
                <span className="text-[11px] font-semibold text-ink-muted shrink-0">
                  sec
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="dd_screen2"
                className="block text-xs font-semibold text-ink"
              >
                Screen 2 (Stock)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="dd_screen2"
                  type="number"
                  min={5}
                  max={300}
                  step={1}
                  disabled={!canEdit || saving}
                  value={settings.screen2Duration}
                  onChange={(e) => updateDuration('screen2Duration', e.target.value)}
                  className="w-full text-xs font-mono font-semibold px-3 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                />
                <span className="text-[11px] font-semibold text-ink-muted shrink-0">
                  sec
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="dd_screen3"
                className="block text-xs font-semibold text-ink"
              >
                Screen 3 (Performance)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="dd_screen3"
                  type="number"
                  min={5}
                  max={300}
                  step={1}
                  disabled={!canEdit || saving}
                  value={settings.screen3Duration}
                  onChange={(e) => updateDuration('screen3Duration', e.target.value)}
                  className="w-full text-xs font-mono font-semibold px-3 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                />
                <span className="text-[11px] font-semibold text-ink-muted shrink-0">
                  sec
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="dd_screen4"
                className="block text-xs font-semibold text-ink"
              >
                Screen 4 (Organogram)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="dd_screen4"
                  type="number"
                  min={5}
                  max={300}
                  step={1}
                  disabled={!canEdit || saving || !settings.showOrganogram}
                  value={settings.screen4Duration}
                  onChange={(e) => updateDuration('screen4Duration', e.target.value)}
                  className="w-full text-xs font-mono font-semibold px-3 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
                />
                <span className="text-[11px] font-semibold text-ink-muted shrink-0">
                  sec
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Data Refresh & Optional Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-1">
          <div className="space-y-1.5">
            <label
              htmlFor="dd_refresh_interval"
              className="block text-xs font-semibold text-ink"
            >
              Automatic Fallback Refresh Interval (seconds)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="dd_refresh_interval"
                type="number"
                min={15}
                max={600}
                step={1}
                disabled={!canEdit || saving}
                value={settings.refreshInterval}
                onChange={(e) => updateDuration('refreshInterval', e.target.value)}
                className="w-40 text-xs font-mono font-semibold px-3 py-2 rounded-erp border border-surface-border bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-brand disabled:opacity-60"
              />
              <span className="text-[11px] text-ink-muted">
                Saved range: 15–600s (Runtime stats refresh follows the 60-minute optimization policy)
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="block text-xs font-semibold text-ink">
              Optional Display Modules
            </span>
            <div className="flex flex-wrap gap-5">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.showStockAlerts}
                  disabled={!canEdit || saving}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      showStockAlerts: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 rounded border-surface-border text-brand focus:ring-brand"
                />
                <span>Show Stock Alerts Panel</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.showOrganogram}
                  disabled={!canEdit || saving}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      showOrganogram: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 rounded border-surface-border text-brand focus:ring-brand"
                />
                <span>Show Organogram Screen</span>
              </label>
            </div>
          </div>
        </div>
      </div>

      {canEdit && (
        <div className="p-4 bg-slate-50/60 dark:bg-slate-800/40 border-t border-surface-border flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={handleResetDefaults}
            className="text-xs font-semibold gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </Button>

          <Button
            type="submit"
            size="sm"
            disabled={saving || !isDirty}
            loading={saving}
            loadingText="Saving Changes..."
            className="px-5 text-xs font-semibold"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Display Settings</span>
          </Button>
        </div>
      )}
    </form>
  )
}
