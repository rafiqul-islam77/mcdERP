import type {
  DigitalDisplaySettings,
  DigitalDisplayTheme,
} from './display-types'

export const DIGITAL_DISPLAY_SETTING_KEYS = {
  ENABLED: 'digital_display.enabled',
  TITLE: 'digital_display.title',
  THEME: 'digital_display.theme',
  AUTO_ROTATE: 'digital_display.auto_rotate',
  SCREEN1_DURATION: 'digital_display.screen1_duration',
  SCREEN2_DURATION: 'digital_display.screen2_duration',
  SCREEN3_DURATION: 'digital_display.screen3_duration',
  SCREEN4_DURATION: 'digital_display.screen4_duration',
  REFRESH_INTERVAL: 'digital_display.refresh_interval',
  SHOW_STOCK_ALERTS: 'digital_display.show_stock_alerts',
  SHOW_ORGANOGRAM: 'digital_display.show_organogram',
} as const

export const ALL_DIGITAL_DISPLAY_SETTING_KEYS = Object.values(DIGITAL_DISPLAY_SETTING_KEYS)

export const DIGITAL_DISPLAY_THEME_OPTIONS: Array<{
  value: DigitalDisplayTheme
  label: string
  description: string
}> = [
  {
    value: 'dark-navy',
    label: 'Dark Navy Command',
    description: 'Deep marine slate with high-contrast blue, emerald, purple & gold TV accents',
  },
  {
    value: 'industrial-charcoal',
    label: 'Industrial Charcoal',
    description: 'Dark gunmetal charcoal surface tuned for bright factory floor glare reduction',
  },
  {
    value: 'midnight-indigo',
    label: 'Midnight Indigo',
    description: 'Rich indigo executive board with crisp luminous charts and gold highlights',
  },
]

export const DEFAULT_DIGITAL_DISPLAY_SETTINGS: DigitalDisplaySettings = {
  enabled: true,
  title: 'DIGITAL DISPLAY BOARD',
  theme: 'dark-navy',
  autoRotate: true,
  screen1Duration: 30,
  screen2Duration: 25,
  screen3Duration: 25,
  screen4Duration: 40,
  refreshInterval: 60,
  showStockAlerts: true,
  showOrganogram: true,
}

export const DIGITAL_DISPLAY_SETTING_META: Record<
  string,
  { label: string; description: string; section: string; setting_type: string }
> = {
  [DIGITAL_DISPLAY_SETTING_KEYS.ENABLED]: {
    label: 'Enable Digital Display',
    description: 'Enable or temporarily disable the wall-mounted Digital Display Board (/digital-display)',
    section: 'digital_display',
    setting_type: 'boolean',
  },
  [DIGITAL_DISPLAY_SETTING_KEYS.TITLE]: {
    label: 'Display Title',
    description: 'Banner title shown in the shared header of the Digital Display Board',
    section: 'digital_display',
    setting_type: 'string',
  },
  [DIGITAL_DISPLAY_SETTING_KEYS.THEME]: {
    label: 'Display Theme',
    description: 'Visual industrial TV color theme (dark-navy, industrial-charcoal, midnight-indigo)',
    section: 'digital_display',
    setting_type: 'string',
  },
  [DIGITAL_DISPLAY_SETTING_KEYS.AUTO_ROTATE]: {
    label: 'Enable Automatic Rotation',
    description: 'Automatically rotate across all enabled Digital Display screens',
    section: 'digital_display',
    setting_type: 'boolean',
  },
  [DIGITAL_DISPLAY_SETTING_KEYS.SCREEN1_DURATION]: {
    label: 'Screen 1 Duration (Seconds)',
    description: 'Display duration in seconds for Screen 1 (Live Daily Operations)',
    section: 'digital_display',
    setting_type: 'integer',
  },
  [DIGITAL_DISPLAY_SETTING_KEYS.SCREEN2_DURATION]: {
    label: 'Screen 2 Duration (Seconds)',
    description: 'Display duration in seconds for Screen 2 (Stock & Inventory Monitoring)',
    section: 'digital_display',
    setting_type: 'integer',
  },
  [DIGITAL_DISPLAY_SETTING_KEYS.SCREEN3_DURATION]: {
    label: 'Screen 3 Duration (Seconds)',
    description: 'Display duration in seconds for Screen 3 (Operational Performance & Alerts)',
    section: 'digital_display',
    setting_type: 'integer',
  },
  [DIGITAL_DISPLAY_SETTING_KEYS.SCREEN4_DURATION]: {
    label: 'Screen 4 Duration (Seconds)',
    description: 'Display duration in seconds for Screen 4 (Department Leadership & Organogram)',
    section: 'digital_display',
    setting_type: 'integer',
  },
  [DIGITAL_DISPLAY_SETTING_KEYS.REFRESH_INTERVAL]: {
    label: 'Automatic Refresh Interval (Seconds)',
    description: 'Periodic background reconciliation polling interval in seconds',
    section: 'digital_display',
    setting_type: 'integer',
  },
  [DIGITAL_DISPLAY_SETTING_KEYS.SHOW_STOCK_ALERTS]: {
    label: 'Show Stock Alerts',
    description: 'Show the Stock Alerts panel on Screen 3 (Zero Stock, Non-Moving Items, Threshold status)',
    section: 'digital_display',
    setting_type: 'boolean',
  },
  [DIGITAL_DISPLAY_SETTING_KEYS.SHOW_ORGANOGRAM]: {
    label: 'Show Organogram Screen',
    description: 'Include Screen 4 (Department Leadership & Organizational Structure) in rotation',
    section: 'digital_display',
    setting_type: 'boolean',
  },
}

function parseBool(raw: string | undefined | null, fallback: boolean): boolean {
  if (raw === undefined || raw === null || raw === '') return fallback
  const n = raw.trim().toLowerCase()
  if (n === 'true' || n === '1' || n === 'yes') return true
  if (n === 'false' || n === '0' || n === 'no') return false
  return fallback
}

function parseClampedInt(
  raw: string | undefined | null,
  fallback: number,
  min: number,
  max: number
): number {
  if (raw === undefined || raw === null || !/^\d+$/.test(raw.trim())) {
    return fallback
  }
  const n = parseInt(raw.trim(), 10)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function normalizeTheme(raw: string | undefined | null): DigitalDisplayTheme {
  const n = (raw || '').trim().toLowerCase()
  if (n === 'industrial-charcoal' || n === 'midnight-indigo' || n === 'dark-navy') {
    return n
  }
  return DEFAULT_DIGITAL_DISPLAY_SETTINGS.theme
}

export function extractDigitalDisplaySettings(
  settings: Map<string, string> | Array<{ setting_key: string; setting_value: string }>
): DigitalDisplaySettings {
  const map = Array.isArray(settings)
    ? new Map(settings.map((s) => [s.setting_key, s.setting_value]))
    : settings

  const titleRaw = map.get(DIGITAL_DISPLAY_SETTING_KEYS.TITLE)?.trim()

  return {
    enabled: parseBool(
      map.get(DIGITAL_DISPLAY_SETTING_KEYS.ENABLED),
      DEFAULT_DIGITAL_DISPLAY_SETTINGS.enabled
    ),
    title:
      titleRaw && titleRaw.length > 0
        ? titleRaw.slice(0, 80)
        : DEFAULT_DIGITAL_DISPLAY_SETTINGS.title,
    theme: normalizeTheme(map.get(DIGITAL_DISPLAY_SETTING_KEYS.THEME)),
    autoRotate: parseBool(
      map.get(DIGITAL_DISPLAY_SETTING_KEYS.AUTO_ROTATE),
      DEFAULT_DIGITAL_DISPLAY_SETTINGS.autoRotate
    ),
    screen1Duration: parseClampedInt(
      map.get(DIGITAL_DISPLAY_SETTING_KEYS.SCREEN1_DURATION),
      DEFAULT_DIGITAL_DISPLAY_SETTINGS.screen1Duration,
      5,
      300
    ),
    screen2Duration: parseClampedInt(
      map.get(DIGITAL_DISPLAY_SETTING_KEYS.SCREEN2_DURATION),
      DEFAULT_DIGITAL_DISPLAY_SETTINGS.screen2Duration,
      5,
      300
    ),
    screen3Duration: parseClampedInt(
      map.get(DIGITAL_DISPLAY_SETTING_KEYS.SCREEN3_DURATION),
      DEFAULT_DIGITAL_DISPLAY_SETTINGS.screen3Duration,
      5,
      300
    ),
    screen4Duration: parseClampedInt(
      map.get(DIGITAL_DISPLAY_SETTING_KEYS.SCREEN4_DURATION),
      DEFAULT_DIGITAL_DISPLAY_SETTINGS.screen4Duration,
      5,
      300
    ),
    refreshInterval: parseClampedInt(
      map.get(DIGITAL_DISPLAY_SETTING_KEYS.REFRESH_INTERVAL),
      DEFAULT_DIGITAL_DISPLAY_SETTINGS.refreshInterval,
      15,
      600
    ),
    showStockAlerts: parseBool(
      map.get(DIGITAL_DISPLAY_SETTING_KEYS.SHOW_STOCK_ALERTS),
      DEFAULT_DIGITAL_DISPLAY_SETTINGS.showStockAlerts
    ),
    showOrganogram: parseBool(
      map.get(DIGITAL_DISPLAY_SETTING_KEYS.SHOW_ORGANOGRAM),
      DEFAULT_DIGITAL_DISPLAY_SETTINGS.showOrganogram
    ),
  }
}

export function validateDigitalDisplaySettingsInput(
  input: Partial<DigitalDisplaySettings>
): { valid: boolean; error?: string; normalized?: DigitalDisplaySettings } {
  const title = (input.title ?? DEFAULT_DIGITAL_DISPLAY_SETTINGS.title).trim()
  if (!title) {
    return { valid: false, error: 'Digital Display Title cannot be empty.' }
  }
  if (title.length > 80) {
    return { valid: false, error: 'Digital Display Title cannot exceed 80 characters.' }
  }

  const theme = (input.theme ?? DEFAULT_DIGITAL_DISPLAY_SETTINGS.theme) as string
  if (!['dark-navy', 'industrial-charcoal', 'midnight-indigo'].includes(theme)) {
    return { valid: false, error: 'Unsupported Digital Display Theme selected.' }
  }

  const durations: Array<[string, number | undefined]> = [
    ['Screen 1 Duration', input.screen1Duration],
    ['Screen 2 Duration', input.screen2Duration],
    ['Screen 3 Duration', input.screen3Duration],
    ['Screen 4 Duration', input.screen4Duration],
  ]

  for (const [label, val] of durations) {
    const n = Number(val)
    if (!Number.isInteger(n) || n < 5 || n > 300) {
      return {
        valid: false,
        error: `${label} must be a whole number between 5 and 300 seconds.`,
      }
    }
  }

  const refresh = Number(input.refreshInterval)
  if (!Number.isInteger(refresh) || refresh < 15 || refresh > 600) {
    return {
      valid: false,
      error: 'Automatic Refresh Interval must be a whole number between 15 and 600 seconds.',
    }
  }

  return {
    valid: true,
    normalized: {
      enabled: Boolean(input.enabled),
      title,
      theme: theme as DigitalDisplayTheme,
      autoRotate: Boolean(input.autoRotate),
      screen1Duration: Number(input.screen1Duration),
      screen2Duration: Number(input.screen2Duration),
      screen3Duration: Number(input.screen3Duration),
      screen4Duration: Number(input.screen4Duration),
      refreshInterval: refresh,
      showStockAlerts: Boolean(input.showStockAlerts),
      showOrganogram: Boolean(input.showOrganogram),
    },
  }
}

export const BANGLADESH_TIMEZONE = 'Asia/Dhaka'

const DHAKA_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/**
 * Computes exact Bangladesh (Asia/Dhaka) business date, month, and year cleanly
 * independent of the host/server OS timezone.
 */
export function getDhakaBusinessDateParts(referenceDate: Date = new Date()): {
  date: string
  year: number
  month: number
  day: number
  monthLabel: string
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: BANGLADESH_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })

  const parts = formatter.formatToParts(referenceDate)
  const yearStr = parts.find((p) => p.type === 'year')?.value ?? '2026'
  const monthStr = parts.find((p) => p.type === 'month')?.value ?? '01'
  const dayStr = parts.find((p) => p.type === 'day')?.value ?? '01'

  const year = parseInt(yearStr, 10)
  const month = parseInt(monthStr, 10)
  const day = parseInt(dayStr, 10)

  return {
    date: `${yearStr}-${monthStr}-${dayStr}`,
    year,
    month,
    day,
    monthLabel: `${DHAKA_MONTH_NAMES[Math.max(0, month - 1)] || 'January'} ${year}`,
  }
}
