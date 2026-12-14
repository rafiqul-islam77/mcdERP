#!/usr/bin/env node
/**
 * Controlled Backfill Utility for Legacy Employee Profile Thumbnails
 *
 * Scans active (non-deleted) profiles that have an existing high-resolution `avatar_path`
 * without an `avatar_thumbnail_path` and generates lightweight 128x128 WebP thumbnails
 * without modifying or deleting the original `avatar_path` objects.
 *
 * Usage:
 *   npx tsx scripts/backfill-avatar-thumbnails.ts --dry-run
 *   npx tsx scripts/backfill-avatar-thumbnails.ts
 */

import * as fs from 'fs'
import * as http from 'http'
import * as path from 'path'
import { execFile } from 'child_process'
import { randomUUID } from 'crypto'
import { createClient } from '@supabase/supabase-js'
import {
  MAX_THUMBNAIL_BYTES,
  PROFILE_PICTURE_BUCKET,
  TARGET_THUMBNAIL_MAX_BYTES,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_WIDTH,
  inspectAndValidateImageBuffer,
} from '../src/lib/profile-picture/validation'

// Load .env.local if present
try {
  const envPath = path.resolve(process.cwd(), '.env.local')
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf8')
    for (const line of envContent.split('\n')) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/)
      if (match) {
        const key = match[1]
        let val = (match[2] || '').trim()
        if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1)
        if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1)
        if (!process.env[key]) process.env[key] = val
      }
    }
  }
} catch {
  // Ignore .env.local read issues
}

function findHeadlessBrowser(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter((p): p is string => Boolean(p))

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

async function generateThumbnailWithHeadlessBrowser(
  browserPath: string,
  originalBytes: Uint8Array,
  originalMime: string
): Promise<Uint8Array> {
  const dataUri = `data:${originalMime};base64,${Buffer.from(originalBytes).toString('base64')}`

  return new Promise((resolve, reject) => {
    const finishResolve = (val: Uint8Array) => {
      clearTimeout(timer)
      resolve(val)
    }
    const finishReject = (err: Error) => {
      clearTimeout(timer)
      reject(err)
    }

    const cleanup = () => {
      try {
        browserProc?.kill()
      } catch {}
      try {
        server.close()
      } catch {}
    }

    const server = http.createServer((req, res) => {
      if (req.url === '/' && req.method === 'GET') {
        const html = `<!doctype html><html><body><script>
          (async () => {
            try {
              const img = new Image();
              img.onload = async () => {
                const side = Math.min(img.naturalWidth, img.naturalHeight);
                const sx = (img.naturalWidth - side) / 2;
                const sy = (img.naturalHeight - side) * 0.16;
                const canvas = document.createElement('canvas');
                canvas.width = ${THUMBNAIL_WIDTH};
                canvas.height = ${THUMBNAIL_HEIGHT};
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, ${THUMBNAIL_WIDTH}, ${THUMBNAIL_HEIGHT});
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, sx, sy, side, side, 0, 0, ${THUMBNAIL_WIDTH}, ${THUMBNAIL_HEIGHT});
                let chosen = null;
                for (const q of [0.9, 0.84, 0.76, 0.68, 0.58, 0.46]) {
                  const blob = await new Promise(r => canvas.toBlob(r, 'image/webp', q));
                  if (blob && blob.type === 'image/webp' && blob.size <= ${TARGET_THUMBNAIL_MAX_BYTES}) {
                    chosen = blob; break;
                  }
                  if (blob && blob.type === 'image/webp' && blob.size <= ${MAX_THUMBNAIL_BYTES}) chosen = blob;
                }
                if (!chosen) throw new Error('Could not encode WebP <= 50 KB');
                await fetch('/upload', { method: 'POST', body: chosen });
              };
              img.onerror = () => fetch('/fail', { method: 'POST', body: 'Image decode error' });
              img.src = ${JSON.stringify(dataUri)};
            } catch (e) {
              fetch('/fail', { method: 'POST', body: String(e) });
            }
          })();
        </script></body></html>`
        res.writeHead(200, { 'Content-Type': 'text/html' })
        res.end(html)
        return
      }

      if (req.url === '/upload' && req.method === 'POST') {
        const chunks: Buffer[] = []
        req.on('data', (c) => chunks.push(c))
        req.on('end', () => {
          res.writeHead(200)
          res.end('ok')
          cleanup()
          finishResolve(new Uint8Array(Buffer.concat(chunks)))
        })
        return
      }

      if (req.url === '/fail' && req.method === 'POST') {
        const chunks: Buffer[] = []
        req.on('data', (c) => chunks.push(c))
        req.on('end', () => {
          res.writeHead(400)
          res.end('fail')
          cleanup()
          finishReject(new Error(Buffer.concat(chunks).toString('utf8')))
        })
        return
      }

      res.writeHead(404)
      res.end()
    })

    let browserProc: ReturnType<typeof execFile> | null = null
    const timer = setTimeout(() => {
      cleanup()
      finishReject(new Error('Thumbnail generation timed out.'))
    }, 20000)

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number }
      browserProc = execFile(
        browserPath,
        [
          '--headless',
          '--disable-gpu',
          '--no-sandbox',
          '--virtual-time-budget=10000',
          `http://127.0.0.1:${addr.port}/`,
        ],
        (err) => {
          if (err && !err.killed) {
            // Browser exit after completion is normal
          }
        }
      )
    })
  })
}

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !serviceKey) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
    process.exit(1)
  }

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: candidates, error } = await admin
    .from('profiles')
    .select('id, employee_id, name, avatar_path, avatar_thumbnail_path')
    .is('deleted_at', null)
    .not('avatar_path', 'is', null)
    .is('avatar_thumbnail_path', null)

  if (error) {
    console.error('Query failed:', error.message)
    process.exit(1)
  }

  const rows = candidates || []
  console.log(`Found ${rows.length} profile(s) with avatar_path missing avatar_thumbnail_path.`)

  if (dryRun || rows.length === 0) {
    for (const row of rows) {
      console.log(`  [DRY RUN] ${row.employee_id} (${row.name}) -> ${row.avatar_path}`)
    }
    return
  }

  const browserPath = findHeadlessBrowser()
  if (!browserPath) {
    console.warn(
      'No local Chromium/Edge binary found for CLI batch encoding. Legacy users will still automatically generate their thumbnail seamlessly on their next Profile visit.'
    )
    return
  }

  let succeeded = 0
  let failed = 0

  for (const row of rows) {
    try {
      const { data: origBlob, error: dlErr } = await admin.storage
        .from(PROFILE_PICTURE_BUCKET)
        .download(row.avatar_path)
      if (dlErr || !origBlob) {
        throw new Error(dlErr?.message || 'Original object missing in storage')
      }

      const origBytes = new Uint8Array(await origBlob.arrayBuffer())
      const origCheck = inspectAndValidateImageBuffer(origBytes)
      if (!origCheck.valid || !origCheck.mimeType) {
        throw new Error(origCheck.error || 'Invalid original image')
      }

      const thumbBytes = await generateThumbnailWithHeadlessBrowser(
        browserPath,
        origBytes,
        origCheck.mimeType
      )
      const thumbCheck = inspectAndValidateImageBuffer(thumbBytes, 'image/webp', {
        maxBytes: MAX_THUMBNAIL_BYTES,
        exactWidth: THUMBNAIL_WIDTH,
        exactHeight: THUMBNAIL_HEIGHT,
      })
      if (!thumbCheck.valid) {
        throw new Error(thumbCheck.error || 'Generated thumbnail failed validation')
      }

      const thumbPath = `${row.id}/thumbnail-${randomUUID()}.webp`
      const { error: upErr } = await admin.storage
        .from(PROFILE_PICTURE_BUCKET)
        .upload(thumbPath, thumbBytes, {
          contentType: 'image/webp',
          upsert: false,
          cacheControl: '31536000',
        })
      if (upErr) throw new Error(upErr.message)

      const { data: updated, error: dbErr } = await admin
        .from('profiles')
        .update({
          avatar_thumbnail_path: thumbPath,
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id)
        .eq('avatar_path', row.avatar_path)
        .is('avatar_thumbnail_path', null)
        .select('id')
        .maybeSingle()

      if (dbErr || !updated) {
        await admin.storage.from(PROFILE_PICTURE_BUCKET).remove([thumbPath]).catch(() => {})
        throw new Error(dbErr?.message || 'Skipped due to concurrent profile change')
      }

      console.log(
        `  [OK] ${row.employee_id} (${row.name}) -> ${thumbPath} (${Math.round(thumbBytes.byteLength / 1024)} KB)`
      )
      succeeded++
    } catch (err: unknown) {
      failed++
      console.error(
        `  [FAIL] ${row.employee_id} (${row.name}):`,
        err instanceof Error ? err.message : String(err)
      )
    }
  }

  console.log(`Backfill completed: ${succeeded} succeeded, ${failed} failed.`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
