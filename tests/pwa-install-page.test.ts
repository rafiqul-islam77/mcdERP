import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  detectInstallPlatform,
  getPlatformInstructions,
  isRunningStandalone,
} from '@/lib/pwa/install-helpers'

const ROOT = process.cwd()

test('PWA Install: platform detection identifies Android Chromium, Windows Chrome/Edge, iOS/iPadOS, and unsupported browsers', () => {
  // Android Chrome
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      5
    ),
    'android-chromium'
  )
  // Android Edge
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0',
      5
    ),
    'android-chromium'
  )
  // Windows Chrome
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      0
    ),
    'desktop-chromium'
  )
  // Windows Edge
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      0
    ),
    'desktop-chromium'
  )
  // iPhone Safari
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      5
    ),
    'ios'
  )
  // iPadOS desktop-mode UA
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      5
    ),
    'ios'
  )
  // Desktop Firefox (unsupported for beforeinstallprompt)
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
      0
    ),
    'unsupported'
  )
  // Desktop Safari
  assert.equal(
    detectInstallPlatform(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      0
    ),
    'unsupported'
  )
})

test('PWA Install: standalone detection and platform instructions handle every platform cleanly', () => {
  assert.equal(isRunningStandalone({ matchMediaStandalone: true }), true)
  assert.equal(isRunningStandalone({ navigatorStandalone: true }), true)
  assert.equal(
    isRunningStandalone({ matchMediaStandalone: false, navigatorStandalone: false }),
    false
  )

  const android = getPlatformInstructions('android-chromium')
  assert.match(android.title, /Android Chrome/i)
  assert.ok(android.steps.length >= 2)

  const desktop = getPlatformInstructions('desktop-chromium')
  assert.match(desktop.title, /Windows/i)
  assert.ok(desktop.steps.length >= 2)

  const ios = getPlatformInstructions('ios')
  assert.match(ios.title, /iPhone|iPad/i)
  assert.ok(ios.steps.some((s) => /Add to Home Screen/i.test(s)))

  const unsupported = getPlatformInstructions('unsupported')
  assert.ok(unsupported.steps.some((s) => /Chrome|Edge|Safari/i.test(s)))
})

test('PWA Install: /install is public in middleware while ERP routes remain protected', () => {
  const mwSrc = fs.readFileSync(path.join(ROOT, 'src/middleware.ts'), 'utf8')
  assert.match(mwSrc, /'\/install'/)
  assert.match(mwSrc, /supabase\.auth\.getUser\(\)/)

  // Confirm protected routes are NOT added to PUBLIC_ROUTES
  const publicMatch = mwSrc.match(/const PUBLIC_ROUTES\s*=\s*\[([\s\S]*?)\]/)
  assert.ok(publicMatch)
  const block = publicMatch[1]
  for (const route of ['/dashboard', '/needle', '/reports', '/administration', '/api/digital-display']) {
    assert.equal(block.includes(route), false, `Protected route must stay protected: ${route}`)
  }
})

test('PWA Install: /install page, login link, and sidebar link preserve security, PWA, and IndexedDB boundaries', () => {
  const installPage = fs.readFileSync(path.join(ROOT, 'src/app/install/page.tsx'), 'utf8')
  const installClient = fs.readFileSync(path.join(ROOT, 'src/components/pwa/install-page-client.tsx'), 'utf8')
  const loginPage = fs.readFileSync(path.join(ROOT, 'src/app/(auth)/login/page.tsx'), 'utf8')
  const sidebar = fs.readFileSync(path.join(ROOT, 'src/components/layout/sidebar.tsx'), 'utf8')

  // Zero Supabase / auth / DB calls on /install
  assert.doesNotMatch(installPage, /supabase|getCurrentUser|createClient/i)
  assert.doesNotMatch(installClient, /supabase|getCurrentUser|createClient|fetch\(/i)

  // Native prompt lifecycle & cleanup
  assert.match(installClient, /addEventListener\('beforeinstallprompt'/)
  assert.match(installClient, /removeEventListener\('beforeinstallprompt'/)
  assert.match(installClient, /addEventListener\('appinstalled'/)
  assert.match(installClient, /removeEventListener\('appinstalled'/)
  assert.match(installClient, /promptingRef\.current/)
  assert.match(installClient, /ELIGIBILITY_TIMEOUT_MS/)
  assert.match(installClient, /App Installed/)
  assert.match(installClient, /Install App/)
  assert.match(installClient, /Open Web App/)
  assert.match(installClient, /AppLogo/)

  // Login and Sidebar entry points
  assert.match(loginPage, /href="\/install"/)
  assert.match(loginPage, /Install App/)
  assert.match(sidebar, /href="\/install"/)
  assert.match(sidebar, /Install App/)

  // Existing PWA & IndexedDB strictly preserved
  const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8')
  assert.doesNotMatch(swSrc, /\/install|beforeinstallprompt/i)
  const manifestSrc = fs.readFileSync(path.join(ROOT, 'src/app/manifest.ts'), 'utf8')
  assert.match(manifestSrc, /display:\s*'standalone'/)
})
