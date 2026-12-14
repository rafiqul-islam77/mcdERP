export const PROFILE_PICTURE_BUCKET = 'employee-avatars'
export const EMPLOYEE_AVATAR_UPDATED_EVENT = 'employee-avatar-updated'

export const MAX_PROFILE_PICTURE_BYTES = 20 * 1024 * 1024 // 20 MB exact
export const MAX_PROFILE_PICTURE_LABEL = '20 MB'

export const THUMBNAIL_WIDTH = 128
export const THUMBNAIL_HEIGHT = 128
export const TARGET_THUMBNAIL_MIN_BYTES = 10 * 1024 // 10 KB
export const TARGET_THUMBNAIL_MAX_BYTES = 30 * 1024 // 30 KB
export const MAX_THUMBNAIL_BYTES = 50 * 1024 // 50 KB hard cap

export const PASSPORT_ASPECT_WIDTH = 35
export const PASSPORT_ASPECT_HEIGHT = 45
export const PASSPORT_ASPECT_RATIO = PASSPORT_ASPECT_WIDTH / PASSPORT_ASPECT_HEIGHT // 7:9

/**
 * URL for the original high-resolution passport profile picture (Organogram & Profile Page).
 */
export function buildAvatarUrl(userId: string, avatarPath?: string | null): string | null {
  if (!avatarPath) return null
  const fileName = avatarPath.split('/').pop() || avatarPath
  return `/api/employees/${userId}/avatar?v=${encodeURIComponent(fileName)}`
}

/**
 * URL strictly for the lightweight 128x128 header thumbnail.
 * Never falls back to the original high-resolution avatar path.
 */
export function buildAvatarThumbnailUrl(
  userId: string,
  avatarThumbnailPath?: string | null
): string | null {
  if (!avatarThumbnailPath) return null
  const fileName = avatarThumbnailPath.split('/').pop() || avatarThumbnailPath
  return `/api/employees/${userId}/avatar?variant=thumbnail&v=${encodeURIComponent(fileName)}`
}

export const ALLOWED_PROFILE_PICTURE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const

export type AllowedProfilePictureMime = (typeof ALLOWED_PROFILE_PICTURE_MIME_TYPES)[number]

const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp'])

const MIME_TO_EXT: Record<AllowedProfilePictureMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export function getExtensionForMime(mime: AllowedProfilePictureMime): string {
  return MIME_TO_EXT[mime]
}

export function normalizeClaimedMimeType(
  mime?: string | null,
  fileName?: string | null
): AllowedProfilePictureMime | null {
  const lowerMime = (mime || '').trim().toLowerCase()
  if (lowerMime === 'image/jpeg' || lowerMime === 'image/jpg') return 'image/jpeg'
  if (lowerMime === 'image/png') return 'image/png'
  if (lowerMime === 'image/webp') return 'image/webp'

  if (!lowerMime && fileName) {
    const ext = fileName.split('.').pop()?.toLowerCase() || ''
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
    if (ext === 'png') return 'image/png'
    if (ext === 'webp') return 'image/webp'
  }

  return null
}

export interface AvatarMetadataValidationResult {
  valid: boolean
  error?: string
  normalizedMime?: AllowedProfilePictureMime
}

/**
 * Validates file extension, MIME type, and 20 MB size limit before upload/processing.
 */
export function validateAvatarFileMetadata(input: {
  name?: string | null
  type?: string | null
  size: number
}): AvatarMetadataValidationResult {
  if (!Number.isFinite(input.size) || input.size <= 0) {
    return { valid: false, error: 'Please select a non-empty image file.' }
  }

  if (input.size > MAX_PROFILE_PICTURE_BYTES) {
    return {
      valid: false,
      error: `Profile picture exceeds the maximum allowed size of ${MAX_PROFILE_PICTURE_LABEL}.`,
    }
  }

  const fileName = (input.name || '').trim()
  if (fileName) {
    const parts = fileName.split('.')
    const ext = parts.length > 1 ? parts.pop()!.toLowerCase() : ''
    if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
      return {
        valid: false,
        error: 'Unsupported file format. Only JPG, JPEG, PNG, and WebP images are allowed.',
      }
    }
  }

  const normalizedMime = normalizeClaimedMimeType(input.type, input.name)
  if (!normalizedMime) {
    return {
      valid: false,
      error: 'Unsupported file format. Only JPG, JPEG, PNG, and WebP images are allowed.',
    }
  }

  return { valid: true, normalizedMime }
}

/**
 * Validates generated header thumbnail metadata against the 50 KB maximum limit.
 */
export function validateThumbnailFileMetadata(input: {
  name?: string | null
  type?: string | null
  size: number
}): AvatarMetadataValidationResult {
  if (!Number.isFinite(input.size) || input.size <= 0) {
    return { valid: false, error: 'Generated thumbnail is empty.' }
  }

  if (input.size > MAX_THUMBNAIL_BYTES) {
    return {
      valid: false,
      error: 'Generated header thumbnail exceeds the maximum allowed size of 50 KB.',
    }
  }

  const normalizedMime = normalizeClaimedMimeType(input.type, input.name)
  if (!normalizedMime) {
    return {
      valid: false,
      error: 'Generated thumbnail format must be WebP, PNG, or JPEG.',
    }
  }

  return { valid: true, normalizedMime }
}

export interface ImageBinaryInspectionResult {
  valid: boolean
  error?: string
  mimeType?: AllowedProfilePictureMime
  width?: number
  height?: number
}

export interface ImageInspectionOptions {
  maxBytes?: number
  maxBytesLabel?: string
  exactWidth?: number
  exactHeight?: number
  maxDimension?: number
}

function readUInt16BE(buf: Uint8Array, offset: number): number {
  return (buf[offset] << 8) | buf[offset + 1]
}

function readUInt16LE(buf: Uint8Array, offset: number): number {
  return buf[offset] | (buf[offset + 1] << 8)
}

function readUInt32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) >>> 0) +
    (buf[offset + 1] << 16) +
    (buf[offset + 2] << 8) +
    buf[offset + 3]
  )
}

function readUInt32LE(buf: Uint8Array, offset: number): number {
  return (
    buf[offset] +
    (buf[offset + 1] << 8) +
    (buf[offset + 2] << 16) +
    ((buf[offset + 3] << 24) >>> 0)
  )
}

function asciiAt(buf: Uint8Array, start: number, len: number): string {
  let s = ''
  for (let i = 0; i < len; i++) {
    s += String.fromCharCode(buf[start + i])
  }
  return s
}

function parsePngDimensions(buf: Uint8Array): { width: number; height: number } | null {
  if (buf.length < 24) return null
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  for (let i = 0; i < signature.length; i++) {
    if (buf[i] !== signature[i]) return null
  }
  if (asciiAt(buf, 12, 4) !== 'IHDR') return null
  const width = readUInt32BE(buf, 16)
  const height = readUInt32BE(buf, 20)
  return { width, height }
}

function parseJpegDimensions(buf: Uint8Array): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return null
  }

  let offset = 2
  while (offset + 1 < buf.length) {
    if (buf[offset] !== 0xff) {
      return null
    }
    while (offset < buf.length && buf[offset] === 0xff) {
      offset++
    }
    if (offset >= buf.length) break

    const marker = buf[offset]
    offset++

    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue
    }
    if (marker === 0xda) {
      break
    }

    if (offset + 2 > buf.length) return null
    const segmentLength = readUInt16BE(buf, offset)
    if (segmentLength < 2 || offset + segmentLength > buf.length) {
      return null
    }

    const isSofMarker =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)

    if (isSofMarker) {
      if (segmentLength < 7 || offset + 7 > buf.length) return null
      const height = readUInt16BE(buf, offset + 3)
      const width = readUInt16BE(buf, offset + 5)
      return { width, height }
    }

    offset += segmentLength
  }

  return null
}

function parseWebpDimensions(buf: Uint8Array): { width: number; height: number } | null {
  if (buf.length < 30) return null
  if (asciiAt(buf, 0, 4) !== 'RIFF' || asciiAt(buf, 8, 4) !== 'WEBP') {
    return null
  }

  const chunkType = asciiAt(buf, 12, 4)
  if (chunkType === 'VP8 ') {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null
    const width = readUInt16LE(buf, 26) & 0x3fff
    const height = readUInt16LE(buf, 28) & 0x3fff
    return { width, height }
  }

  if (chunkType === 'VP8L') {
    if (buf[20] !== 0x2f) return null
    const bits = readUInt32LE(buf, 21)
    const width = (bits & 0x3fff) + 1
    const height = ((bits >> 14) & 0x3fff) + 1
    return { width, height }
  }

  if (chunkType === 'VP8X') {
    const width = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1
    const height = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1
    return { width, height }
  }

  return null
}

/**
 * Validates raw uploaded image bytes via magic numbers, size limit, and structural dimensions
 * to prevent spoofed MIME types, non-image payloads, or malformed files.
 */
export function inspectAndValidateImageBuffer(
  buffer: Uint8Array,
  claimedMimeType?: string | null,
  options?: ImageInspectionOptions
): ImageBinaryInspectionResult {
  const maxBytes = options?.maxBytes ?? MAX_PROFILE_PICTURE_BYTES
  const maxBytesLabel =
    options?.maxBytesLabel ??
    (maxBytes === MAX_THUMBNAIL_BYTES ? '50 KB' : MAX_PROFILE_PICTURE_LABEL)
  const maxDimension = options?.maxDimension ?? 16000

  if (!buffer || buffer.length === 0) {
    return { valid: false, error: 'Uploaded image file is empty.' }
  }

  if (buffer.length > maxBytes) {
    return {
      valid: false,
      error: `Image exceeds the maximum allowed size of ${maxBytesLabel}.`,
    }
  }

  let detectedMime: AllowedProfilePictureMime | null = null
  let dimensions: { width: number; height: number } | null = null

  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    detectedMime = 'image/png'
    dimensions = parsePngDimensions(buffer)
  } else if (buffer.length >= 4 && bufStartsWithJpeg(buffer)) {
    detectedMime = 'image/jpeg'
    dimensions = parseJpegDimensions(buffer)
  } else if (
    buffer.length >= 12 &&
    asciiAt(buffer, 0, 4) === 'RIFF' &&
    asciiAt(buffer, 8, 4) === 'WEBP'
  ) {
    detectedMime = 'image/webp'
    dimensions = parseWebpDimensions(buffer)
  }

  if (!detectedMime) {
    return {
      valid: false,
      error: 'Invalid image file. Only genuine JPG, JPEG, PNG, and WebP images are supported.',
    }
  }

  if (
    !dimensions ||
    dimensions.width <= 0 ||
    dimensions.height <= 0 ||
    dimensions.width > maxDimension ||
    dimensions.height > maxDimension
  ) {
    return {
      valid: false,
      error: 'Corrupted or invalid image dimensions.',
    }
  }

  if (
    options?.exactWidth !== undefined &&
    options?.exactHeight !== undefined &&
    (dimensions.width !== options.exactWidth || dimensions.height !== options.exactHeight)
  ) {
    return {
      valid: false,
      error: `Thumbnail must be exactly ${options.exactWidth}x${options.exactHeight} pixels.`,
    }
  }

  const normalizedClaim = normalizeClaimedMimeType(claimedMimeType)
  if (normalizedClaim && normalizedClaim !== detectedMime) {
    return {
      valid: false,
      error: 'File content does not match the declared image format.',
    }
  }

  return {
    valid: true,
    mimeType: detectedMime,
    width: dimensions.width,
    height: dimensions.height,
  }
}

function bufStartsWithJpeg(buffer: Uint8Array): boolean {
  return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
}

/**
 * Computes native cropped passport box and 1:1 upper-face thumbnail box from a natural image.
 */
export function computePortraitCropBoxes(params: {
  naturalWidth: number
  naturalHeight: number
  cropFrameWidth: number
  cropFrameHeight: number
  zoom: number
  offsetX: number
  offsetY: number
}) {
  const { naturalWidth, naturalHeight, cropFrameWidth, cropFrameHeight, zoom, offsetX, offsetY } =
    params

  const baseScale = Math.max(cropFrameWidth / naturalWidth, cropFrameHeight / naturalHeight)
  const scale = baseScale * zoom
  const drawWidth = naturalWidth * scale
  const drawHeight = naturalHeight * scale

  const maxOffsetX = Math.max(0, (drawWidth - cropFrameWidth) / 2)
  const maxOffsetY = Math.max(0, (drawHeight - cropFrameHeight) / 2)
  const clampedX = Math.max(-maxOffsetX, Math.min(maxOffsetX, offsetX))
  const clampedY = Math.max(-maxOffsetY, Math.min(maxOffsetY, offsetY))

  const frameLeft = (cropFrameWidth - drawWidth) / 2 + clampedX
  const frameTop = (cropFrameHeight - drawHeight) / 2 + clampedY

  const sx = Math.max(0, -frameLeft / scale)
  const sy = Math.max(0, -frameTop / scale)
  const sw = Math.max(1, Math.min(naturalWidth - sx, cropFrameWidth / scale))
  const sh = Math.max(1, Math.min(naturalHeight - sy, cropFrameHeight / scale))

  // Preserve exact 35:45 passport proportions at native resolution
  const outputWidth = Math.max(1, Math.round(sw))
  const outputHeight = Math.max(
    1,
    Math.round((outputWidth * PASSPORT_ASPECT_HEIGHT) / PASSPORT_ASPECT_WIDTH)
  )

  // 1:1 square inside the passport crop biased slightly upward (16%) to center heads cleanly
  const squareSide = Math.max(1, Math.min(naturalWidth, naturalHeight, Math.round(Math.min(sw, sh))))
  const thumbSx = Math.max(0, sx + (sw - squareSide) / 2)
  const thumbSy = Math.max(0, sy + (sh - squareSide) * 0.16)

  return {
    sx,
    sy,
    sw,
    sh,
    outputWidth,
    outputHeight,
    thumbSx,
    thumbSy,
    thumbSize: squareSide,
    clampedX,
    clampedY,
    frameLeft,
    frameTop,
    drawWidth,
    drawHeight,
  }
}
