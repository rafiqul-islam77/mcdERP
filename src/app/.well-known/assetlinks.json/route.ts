import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const ANDROID_PACKAGE_NAME = 'com.gms.mcderp'
const SHA256_FINGERPRINT_PATTERN = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/i

/**
 * Serves Android Digital Asset Links for Trusted Web Activity (TWA) ownership
 * verification at `https://gms-mcd.vercel.app/.well-known/assetlinks.json`.
 *
 * Security:
 * - Reads signing certificate SHA-256 fingerprint(s) strictly from the
 *   `ANDROID_TWA_SHA256_FINGERPRINT` environment variable (comma-separated
 *   for future key rotation).
 * - Never publishes fake or placeholder fingerprints: returns `[]` until the
 *   actual release signing certificate fingerprint is configured.
 * - Intentionally public via `src/middleware.ts` matcher exclusion; all ERP
 *   routes retain full authentication enforcement.
 */
function parseVerifiedFingerprints(raw: string | undefined): string[] {
  if (!raw) return []
  const seen = new Set<string>()
  const valid: string[] = []

  for (const part of raw.split(',')) {
    const normalized = part.trim().toUpperCase()
    if (!SHA256_FINGERPRINT_PATTERN.test(normalized)) continue
    if (!seen.has(normalized)) {
      seen.add(normalized)
      valid.push(normalized)
    }
  }

  return valid
}

export async function GET() {
  const fingerprints = parseVerifiedFingerprints(
    process.env.ANDROID_TWA_SHA256_FINGERPRINT
  )

  const body =
    fingerprints.length > 0
      ? [
          {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: {
              namespace: 'android_app',
              package_name: ANDROID_PACKAGE_NAME,
              sha256_cert_fingerprints: fingerprints,
            },
          },
        ]
      : []

  return NextResponse.json(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  })
}
