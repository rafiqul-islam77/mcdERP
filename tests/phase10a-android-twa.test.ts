import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { GET as getAssetLinks } from '@/app/.well-known/assetlinks.json/route'

const ROOT = process.cwd()

test('Phase 10A: Digital Asset Links route returns [] when unset and valid statement when fingerprint configured', async () => {
  const prev = process.env.ANDROID_TWA_SHA256_FINGERPRINT
  try {
    // 1. Unset -> empty array (never emits fake/placeholder fingerprints)
    delete process.env.ANDROID_TWA_SHA256_FINGERPRINT
    const resEmpty = await getAssetLinks()
    assert.equal(resEmpty.status, 200)
    assert.match(resEmpty.headers.get('content-type') || '', /application\/json/i)
    assert.deepEqual(await resEmpty.json(), [])

    // 2. Invalid placeholder rejected cleanly
    process.env.ANDROID_TWA_SHA256_FINGERPRINT = 'REPLACE_ME_NOT_A_REAL_HASH'
    const resInvalid = await getAssetLinks()
    assert.equal(resInvalid.status, 200)
    assert.deepEqual(await resInvalid.json(), [])

    // 3. Valid SHA-256 fingerprint(s) emitted normalized & deduplicated
    const fp1 = 'aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99:aa:bb:cc:dd:ee:ff:00:11:22:33:44:55:66:77:88:99'
    const fp2 = '11:22:33:44:55:66:77:88:99:00:AA:BB:CC:DD:EE:FF:11:22:33:44:55:66:77:88:99:00:AA:BB:CC:DD:EE:FF'
    process.env.ANDROID_TWA_SHA256_FINGERPRINT = `${fp1}, ${fp2}, ${fp1.toUpperCase()}`
    const resValid = await getAssetLinks()
    assert.equal(resValid.status, 200)
    const json = await resValid.json()
    assert.deepEqual(json, [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.gms.mcderp',
          sha256_cert_fingerprints: [fp1.toUpperCase(), fp2.toUpperCase()],
        },
      },
    ])
  } finally {
    if (prev === undefined) delete process.env.ANDROID_TWA_SHA256_FINGERPRINT
    else process.env.ANDROID_TWA_SHA256_FINGERPRINT = prev
  }
})

test('Phase 10A: Middleware excludes /.well-known/assetlinks.json while preserving protected route auth', () => {
  const mwSrc = fs.readFileSync(path.join(ROOT, 'src/middleware.ts'), 'utf8')
  assert.equal(mwSrc.includes('\\\\.well-known/assetlinks\\\\.json'), true)
  assert.equal(mwSrc.includes('manifest\\\\.webmanifest'), true)
  assert.equal(mwSrc.includes('sw\\\\.js'), true)
  assert.equal(mwSrc.includes('offline\\\\.html'), true)
  assert.match(mwSrc, /supabase\.auth\.getUser\(\)/)

  // Verify the actual unescaped middleware matcher skips /.well-known/assetlinks.json and still matches /dashboard
  const matcherMatch = mwSrc.match(/matcher:\s*\[\s*'([^']+)'/)
  assert.ok(matcherMatch, 'Middleware matcher regex not found')
  const runtimePattern = matcherMatch[1].replace(/\\\\/g, '\\')
  const regex = new RegExp(`^${runtimePattern}$`)
  assert.equal(regex.test('/.well-known/assetlinks.json'), false, 'assetlinks.json must bypass auth middleware')
  assert.equal(regex.test('/dashboard'), true, '/dashboard must remain protected by middleware')
  assert.equal(regex.test('/needle/daily-entry'), true, '/needle/daily-entry must remain protected')
})

test('Phase 10A: Android TWA project config, icons, security boundaries, and GitHub Actions workflow are consistent', () => {
  const twaManifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'android/twa/twa-manifest.json'), 'utf8')
  )
  assert.equal(twaManifest.packageId, 'com.gms.mcderp')
  assert.equal(twaManifest.host, 'gms-mcd.vercel.app')
  assert.equal(twaManifest.name, 'GMS MCD ERP')
  assert.equal(twaManifest.launcherName, 'MCD ERP')
  assert.equal(twaManifest.display, 'standalone')
  assert.equal(twaManifest.startUrl, '/')
  assert.equal(twaManifest.enableNotifications, false)
  assert.deepEqual(twaManifest.fingerprints, [])

  const androidManifest = fs.readFileSync(
    path.join(ROOT, 'android/twa/app/src/main/AndroidManifest.xml'),
    'utf8'
  )
  assert.match(androidManifest, /com\.google\.androidbrowserhelper\.trusted\.LauncherActivity/)
  assert.match(androidManifest, /android:autoVerify="true"/)
  assert.match(androidManifest, /android:exported="true"/)
  assert.doesNotMatch(
    androidManifest,
    /CAMERA|RECORD_AUDIO|ACCESS_FINE_LOCATION|ACCESS_COARSE_LOCATION|READ_CONTACTS|READ_SMS|READ_PHONE_STATE|EXTERNAL_STORAGE/
  )

  const appGradle = fs.readFileSync(path.join(ROOT, 'android/twa/app/build.gradle'), 'utf8')
  assert.match(appGradle, /applicationId 'com\.gms\.mcderp'/)
  assert.match(appGradle, /https:\/\/gms-mcd\.vercel\.app\//)
  assert.match(appGradle, /System\.getenv\('ANDROID_KEYSTORE_PATH'\)/)
  assert.doesNotMatch(appGradle, /SUPABASE_SERVICE_ROLE_KEY|service_role/i)

  const workflow = fs.readFileSync(
    path.join(ROOT, '.github/workflows/build-android-apk.yml'),
    'utf8'
  )
  assert.match(workflow, /workflow_dispatch:/)
  assert.match(workflow, /ANDROID_KEYSTORE_BASE64/)
  assert.match(workflow, /apksigner/)
  assert.match(workflow, /upload-artifact@v4/)
  assert.match(workflow, /shred -u/)
  assert.match(workflow, /GMS-MCD-ERP-android\.apk/)

  // Confirm all mipmap densities + splash icon exist and are non-empty PNGs
  for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    for (const file of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      const full = path.join(ROOT, 'android/twa/app/src/main/res', `mipmap-${density}`, file)
      assert.equal(fs.existsSync(full), true, `Missing ${full}`)
      assert.ok(fs.statSync(full).size > 500, `Icon too small: ${full}`)
    }
  }
  assert.equal(
    fs.existsSync(path.join(ROOT, 'android/twa/app/src/main/res/drawable-nodpi/splash.png')),
    true
  )

  // Confirm no keystore committed inside android/twa
  const rootGitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')
  assert.match(rootGitignore, /\*\.keystore/)
  assert.match(rootGitignore, /\*\.jks/)

  // Confirm existing PWA SW and IndexedDB files remain untouched by TWA config
  const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8')
  assert.doesNotMatch(swSrc, /com\.gms\.mcderp|twa/i)
})
