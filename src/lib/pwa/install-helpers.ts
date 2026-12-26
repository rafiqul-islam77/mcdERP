export type InstallPlatform =
  | 'android-chromium'
  | 'desktop-chromium'
  | 'ios'
  | 'unsupported'

export type InstallStatus =
  | 'checking'
  | 'available'
  | 'prompting'
  | 'accepted'
  | 'dismissed'
  | 'installed'
  | 'manual'
  | 'unavailable'

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[]
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed'
    platform: string
  }>
  prompt(): Promise<void>
}

export interface PlatformInstructions {
  title: string
  steps: string[]
}

/**
 * Detects the browser platform for PWA installation guidance.
 * Pure helper with no side effects or browser globals so it is unit-testable.
 */
export function detectInstallPlatform(
  userAgent: string,
  maxTouchPoints = 0
): InstallPlatform {
  const ua = userAgent || ''

  // iOS / iPadOS (including iPadOS 13+ reporting Macintosh with touch points)
  const isIosDevice = /iPhone|iPad|iPod/i.test(ua)
  const isIpadOsDesktopUa = /Macintosh/i.test(ua) && maxTouchPoints > 1
  if (isIosDevice || isIpadOsDesktopUa) {
    return 'ios'
  }

  // Android Chromium browsers (Chrome, Edge, Samsung Internet, Opera, etc.)
  const isAndroid = /Android/i.test(ua)
  const isChromiumToken = /Chrome|Chromium|EdgA?|SamsungBrowser|OPR\//i.test(ua)
  if (isAndroid && isChromiumToken && !/Firefox|FxiOS/i.test(ua)) {
    return 'android-chromium'
  }

  // Desktop Chromium browsers (Chrome, Edge, Opera, Brave, etc.)
  const isDesktopChromium =
    !isAndroid &&
    /Chrome|Chromium|Edg\/|OPR\//i.test(ua) &&
    !/Firefox|FxiOS|Safari\/.*Version\//i.test(ua.replace(/Chrome\/[^\s]+/i, ''))

  if (isDesktopChromium) {
    return 'desktop-chromium'
  }

  return 'unsupported'
}

/**
 * Detects whether the app is currently running in standalone (installed PWA) mode.
 * Returns true only when positively confirmed by standard or iOS APIs.
 */
export function isRunningStandalone(input: {
  matchMediaStandalone?: boolean
  navigatorStandalone?: boolean
}): boolean {
  return Boolean(input.matchMediaStandalone || input.navigatorStandalone)
}

/**
 * Returns concise platform-specific manual installation steps when native
 * `beforeinstallprompt` is unavailable or unsupported.
 */
export function getPlatformInstructions(
  platform: InstallPlatform
): PlatformInstructions {
  switch (platform) {
    case 'android-chromium':
      return {
        title: 'Install from Android Chrome',
        steps: [
          'Tap the three-dot menu (⋮) in the top-right corner of Chrome.',
          'Select "Install app" or "Add to Home screen".',
          'Confirm by tapping "Install".',
        ],
      }
    case 'desktop-chromium':
      return {
        title: 'Install on Windows (Chrome / Edge)',
        steps: [
          'Click the install icon in the right side of the browser address bar.',
          'Or open the browser menu (⋮ / ⋯) and select "Install GMS MCD ERP" (under Apps in Edge, or Cast, save, and share in Chrome).',
          'Confirm by clicking "Install".',
        ],
      }
    case 'ios':
      return {
        title: 'Install on iPhone or iPad',
        steps: [
          'Open this page in Safari if you are using another browser.',
          'Tap the Share button at the bottom (or top on iPad) of the screen.',
          'Scroll down and tap "Add to Home Screen", then tap "Add".',
        ],
      }
    case 'unsupported':
    default:
      return {
        title: 'Browser installation note',
        steps: [
          'This browser does not provide direct one-tap app installation.',
          'For the best installable experience, open this page in Chrome or Edge on Android/Windows, or Safari on iPhone/iPad.',
          'You can continue using GMS MCD ERP directly in this browser via "Open Web App".',
        ],
      }
  }
}
