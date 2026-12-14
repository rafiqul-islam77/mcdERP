'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import {
  Camera,
  Upload,
  Trash2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  AlertCircle,
  User as UserIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { useToast } from '@/components/ui/toast'
import { getSupabaseBrowserClient } from '@/lib/supabase/client'
import {
  EMPLOYEE_AVATAR_UPDATED_EVENT,
  MAX_PROFILE_PICTURE_BYTES,
  MAX_PROFILE_PICTURE_LABEL,
  MAX_THUMBNAIL_BYTES,
  PASSPORT_ASPECT_HEIGHT,
  PASSPORT_ASPECT_RATIO,
  PASSPORT_ASPECT_WIDTH,
  PROFILE_PICTURE_BUCKET,
  TARGET_THUMBNAIL_MAX_BYTES,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_WIDTH,
  buildAvatarUrl,
  computePortraitCropBoxes,
  validateAvatarFileMetadata,
} from '@/lib/profile-picture/validation'

export { buildAvatarUrl }

const CROP_FRAME_WIDTH = 245 // 35 * 7
const CROP_FRAME_HEIGHT = 315 // 45 * 7
const MAX_SAFE_CANVAS_PIXELS = 16_000_000

interface LoadedCropImage {
  src: string
  element: HTMLImageElement
  originalFile: File
  naturalWidth: number
  naturalHeight: number
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp'
  originalName: string
}

function encodeCanvasBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality))
}

async function generateThumbnailBlobFromRect(params: {
  source: HTMLImageElement
  sx: number
  sy: number
  size: number
}): Promise<{ blob: Blob; mime: 'image/webp' | 'image/jpeg' | 'image/png' }> {
  const { source, sx, sy, size } = params
  const canvas = document.createElement('canvas')
  canvas.width = THUMBNAIL_WIDTH
  canvas.height = THUMBNAIL_HEIGHT

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Unable to initialize thumbnail canvas.')
  }

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, sx, sy, size, size, 0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT)

  // Prefer WebP aiming cleanly at 10-30 KB target, strictly capped <= 50 KB
  for (const quality of [0.9, 0.84, 0.76, 0.68, 0.58, 0.46]) {
    const candidate = await encodeCanvasBlob(canvas, 'image/webp', quality)
    if (candidate && candidate.type === 'image/webp' && candidate.size > 0) {
      if (candidate.size <= TARGET_THUMBNAIL_MAX_BYTES) {
        return { blob: candidate, mime: 'image/webp' }
      }
      if (candidate.size <= MAX_THUMBNAIL_BYTES && quality === 0.46) {
        return { blob: candidate, mime: 'image/webp' }
      }
    }
  }

  const finalWebp = await encodeCanvasBlob(canvas, 'image/webp', 0.4)
  if (
    finalWebp &&
    finalWebp.type === 'image/webp' &&
    finalWebp.size > 0 &&
    finalWebp.size <= MAX_THUMBNAIL_BYTES
  ) {
    return { blob: finalWebp, mime: 'image/webp' }
  }

  // Defensive fallback only if browser lacks WebP canvas export
  for (const quality of [0.84, 0.72, 0.6, 0.48]) {
    const jpeg = await encodeCanvasBlob(canvas, 'image/jpeg', quality)
    if (jpeg && jpeg.size > 0 && jpeg.size <= MAX_THUMBNAIL_BYTES) {
      return { blob: jpeg, mime: 'image/jpeg' }
    }
  }

  throw new Error('Failed to generate optimized header thumbnail within 50 KB limit.')
}

export function ProfilePictureManager({
  userId,
  employeeName,
  initialAvatarPath,
  initialThumbnailPath = null,
  canManage,
  details,
}: {
  userId: string
  employeeName: string
  initialAvatarPath: string | null
  initialThumbnailPath?: string | null
  canManage: boolean
  details?: React.ReactNode
}) {
  const router = useRouter()
  const { toast } = useToast()

  const fileInputRef = React.useRef<HTMLInputElement | null>(null)
  const previewCanvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const backfillAttemptedRef = React.useRef<string | null>(null)
  const dragStartRef = React.useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
  } | null>(null)

  const [avatarPath, setAvatarPath] = React.useState<string | null>(initialAvatarPath)
  const [thumbnailPath, setThumbnailPath] = React.useState<string | null>(initialThumbnailPath)
  const [imgLoadFailed, setImgLoadFailed] = React.useState(false)

  React.useEffect(() => {
    setAvatarPath(initialAvatarPath)
    setThumbnailPath(initialThumbnailPath)
    setImgLoadFailed(false)
  }, [initialAvatarPath, initialThumbnailPath])

  // Upload & Crop modal state
  const [cropModalOpen, setCropModalOpen] = React.useState(false)
  const [loadedImage, setLoadedImage] = React.useState<LoadedCropImage | null>(null)
  const [zoom, setZoom] = React.useState(1)
  const [offset, setOffset] = React.useState({ x: 0, y: 0 })
  const [validationError, setValidationError] = React.useState<string | null>(null)
  const [uploading, setUploading] = React.useState(false)

  // Remove confirmation modal state
  const [removeModalOpen, setRemoveModalOpen] = React.useState(false)
  const [removing, setRemoving] = React.useState(false)

  // Cleanup object URL when replaced or unmounted
  React.useEffect(() => {
    return () => {
      if (loadedImage?.src) {
        URL.revokeObjectURL(loadedImage.src)
      }
    }
  }, [loadedImage])

  const closeCropModal = React.useCallback(() => {
    if (uploading) return
    setCropModalOpen(false)
    setLoadedImage(null)
    setValidationError(null)
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }, [uploading])

  const computeLayout = React.useCallback(
    (img: LoadedCropImage, currentZoom: number, currentOffset: { x: number; y: number }) => {
      const boxes = computePortraitCropBoxes({
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        cropFrameWidth: CROP_FRAME_WIDTH,
        cropFrameHeight: CROP_FRAME_HEIGHT,
        zoom: currentZoom,
        offsetX: currentOffset.x,
        offsetY: currentOffset.y,
      })

      return {
        ...boxes,
        left: boxes.frameLeft,
        top: boxes.frameTop,
      }
    },
    []
  )

  // Keep preview canvas synchronized with cropper state
  React.useEffect(() => {
    if (!cropModalOpen || !loadedImage || !previewCanvasRef.current) return
    const canvas = previewCanvasRef.current
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const { left, top, drawWidth, drawHeight } = computeLayout(loadedImage, zoom, offset)
    const ratioX = canvas.width / CROP_FRAME_WIDTH
    const ratioY = canvas.height / CROP_FRAME_HEIGHT

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#f8fafc'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(
      loadedImage.element,
      left * ratioX,
      top * ratioY,
      drawWidth * ratioX,
      drawHeight * ratioY
    )
  }, [cropModalOpen, loadedImage, zoom, offset, computeLayout])

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setValidationError(null)
    const meta = validateAvatarFileMetadata({
      name: file.name,
      type: file.type,
      size: file.size,
    })

    if (!meta.valid || !meta.normalizedMime) {
      const msg = meta.error || 'Invalid image file.'
      setValidationError(msg)
      toast(msg, 'error')
      return
    }

    const objectUrl = URL.createObjectURL(file)
    const img = new window.Image()

    img.onload = () => {
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        URL.revokeObjectURL(objectUrl)
        const msg = 'The selected file does not contain a valid image.'
        setValidationError(msg)
        toast(msg, 'error')
        return
      }

      setLoadedImage({
        src: objectUrl,
        element: img,
        originalFile: file,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        mimeType: meta.normalizedMime!,
        originalName: file.name,
      })
      setZoom(1)
      setOffset({ x: 0, y: 0 })
      setValidationError(null)
      setCropModalOpen(true)
    }

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      const msg = 'Could not read image file. Please select a valid JPG, PNG, or WebP picture.'
      setValidationError(msg)
      toast(msg, 'error')
    }

    img.src = objectUrl
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loadedImage) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragStartRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loadedImage || !dragStartRef.current || dragStartRef.current.pointerId !== e.pointerId) {
      return
    }

    const dx = e.clientX - dragStartRef.current.startX
    const dy = e.clientY - dragStartRef.current.startY
    const layout = computeLayout(loadedImage, zoom, {
      x: dragStartRef.current.originX + dx,
      y: dragStartRef.current.originY + dy,
    })

    setOffset({ x: layout.clampedX, y: layout.clampedY })
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current && dragStartRef.current.pointerId === e.pointerId) {
      dragStartRef.current = null
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    }
  }

  const handleZoomChange = (nextZoom: number) => {
    if (!loadedImage) return
    const clampedZoom = Math.max(1, Math.min(3, nextZoom))
    const layout = computeLayout(loadedImage, clampedZoom, offset)
    setZoom(clampedZoom)
    setOffset({ x: layout.clampedX, y: layout.clampedY })
  }

  /**
   * Produces both high-resolution passport-cropped original image (preserving native resolution
   * and original quality up to 20 MB) AND the automatic 128x128 WebP header thumbnail (<= 50 KB).
   */
  const renderOriginalAndThumbnail = async (
    img: LoadedCropImage
  ): Promise<{
    originalBlob: Blob
    originalMime: 'image/jpeg' | 'image/png' | 'image/webp'
    originalName: string
    thumbnailBlob: Blob
    thumbnailMime: 'image/webp' | 'image/jpeg' | 'image/png'
  }> => {
    const boxes = computeLayout(img, zoom, offset)

    // Generate 128x128 lightweight header thumbnail from same crop framing
    const thumbResult = await generateThumbnailBlobFromRect({
      source: img.element,
      sx: boxes.thumbSx,
      sy: boxes.thumbSy,
      size: boxes.thumbSize,
    })

    // Preserve untouched original file bytes if no zoom/pan was applied and image is already 35:45
    const naturalRatio = img.naturalWidth / img.naturalHeight
    const isExactNativePassportFrame =
      zoom === 1 &&
      Math.abs(boxes.clampedX) < 0.5 &&
      Math.abs(boxes.clampedY) < 0.5 &&
      Math.abs(naturalRatio - PASSPORT_ASPECT_RATIO) <= 0.015 &&
      img.originalFile.size <= MAX_PROFILE_PICTURE_BYTES

    if (isExactNativePassportFrame) {
      return {
        originalBlob: img.originalFile,
        originalMime: img.mimeType,
        originalName: img.originalName,
        thumbnailBlob: thumbResult.blob,
        thumbnailMime: thumbResult.mime,
      }
    }

    // Export cropped area at full native pixel resolution (only clamp extreme canvas area for browser safety)
    let targetW = boxes.outputWidth
    let targetH = boxes.outputHeight
    const pixelCount = targetW * targetH
    if (pixelCount > MAX_SAFE_CANVAS_PIXELS) {
      const ratio = Math.sqrt(MAX_SAFE_CANVAS_PIXELS / pixelCount)
      targetW = Math.max(1, Math.floor(targetW * ratio))
      targetH = Math.max(1, Math.round((targetW * PASSPORT_ASPECT_HEIGHT) / PASSPORT_ASPECT_WIDTH))
    }

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH

    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Unable to initialize image crop canvas.')
    }

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, targetW, targetH)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img.element, boxes.sx, boxes.sy, boxes.sw, boxes.sh, 0, 0, targetW, targetH)

    let targetMime: 'image/jpeg' | 'image/png' | 'image/webp' = img.mimeType
    let origBlob = await encodeCanvasBlob(
      canvas,
      targetMime,
      targetMime === 'image/png' ? undefined : 0.96
    )

    // Only compress/switch format if lossless crop happened to exceed the 20 MB maximum
    if ((!origBlob || origBlob.size > MAX_PROFILE_PICTURE_BYTES) && targetMime === 'image/png') {
      targetMime = 'image/webp'
      origBlob = await encodeCanvasBlob(canvas, 'image/webp', 0.95)
    }
    if (origBlob && origBlob.size > MAX_PROFILE_PICTURE_BYTES) {
      targetMime = 'image/jpeg'
      origBlob = await encodeCanvasBlob(canvas, 'image/jpeg', 0.92)
    }

    if (!origBlob || origBlob.size === 0) {
      throw new Error('Failed to generate cropped profile picture.')
    }
    if (origBlob.size > MAX_PROFILE_PICTURE_BYTES) {
      throw new Error(
        `Processed image exceeds ${MAX_PROFILE_PICTURE_LABEL}. Please crop tighter or choose a smaller image.`
      )
    }

    const ext = targetMime === 'image/png' ? 'png' : targetMime === 'image/webp' ? 'webp' : 'jpg'
    return {
      originalBlob: origBlob,
      originalMime: targetMime,
      originalName: `passport-avatar.${ext}`,
      thumbnailBlob: thumbResult.blob,
      thumbnailMime: thumbResult.mime,
    }
  }

  const uploadViaSignedDirectFlow = async (payload: {
    originalBlob: Blob
    originalMime: 'image/jpeg' | 'image/png' | 'image/webp'
    originalName: string
    thumbnailBlob: Blob
    thumbnailMime: 'image/webp' | 'image/jpeg' | 'image/png'
  }): Promise<{ avatarPath: string; thumbnailPath: string | null }> => {
    const thumbExt =
      payload.thumbnailMime === 'image/png'
        ? 'png'
        : payload.thumbnailMime === 'image/jpeg'
        ? 'jpg'
        : 'webp'

    // 1. Prepare authorized signed upload URLs
    const prepareRes = await fetch(`/api/employees/${userId}/avatar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'prepare',
        original: {
          name: payload.originalName,
          type: payload.originalMime,
          size: payload.originalBlob.size,
        },
        thumbnail: {
          name: `thumb.${thumbExt}`,
          type: payload.thumbnailMime,
          size: payload.thumbnailBlob.size,
        },
      }),
    })

    const prepJson = await prepareRes.json().catch(() => null)
    if (!prepareRes.ok || !prepJson?.success || !prepJson?.data) {
      throw new Error(prepJson?.error || 'Failed to prepare profile picture upload.')
    }

    const {
      originalPath,
      thumbnailPath: nextThumbPath,
      originalContentType,
      thumbnailContentType,
      originalUpload,
      thumbnailUpload,
    } = prepJson.data

    const supabase = getSupabaseBrowserClient()
    const storageBucket = supabase.storage.from(PROFILE_PICTURE_BUCKET)

    // 2. Direct-to-storage upload (supports full 20 MB without serverless request-body limit)
    const [origUp, thumbUp] = await Promise.all([
      storageBucket.uploadToSignedUrl(originalPath, originalUpload.token, payload.originalBlob, {
        contentType: originalContentType,
        cacheControl: '31536000',
      }),
      storageBucket.uploadToSignedUrl(nextThumbPath, thumbnailUpload.token, payload.thumbnailBlob, {
        contentType: thumbnailContentType,
        cacheControl: '31536000',
      }),
    ])

    if (origUp.error || thumbUp.error) {
      // Abort staged uploads cleanly so zero orphan files stay in storage
      await fetch(`/api/employees/${userId}/avatar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'abort',
          paths: [originalPath, nextThumbPath],
        }),
      }).catch(() => {})

      throw new Error(
        origUp.error?.message || thumbUp.error?.message || 'Direct image upload to storage failed.'
      )
    }

    // 3. Commit verified dual image references in DB & clean old files
    const commitRes = await fetch(`/api/employees/${userId}/avatar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'commit',
        originalPath,
        thumbnailPath: nextThumbPath,
      }),
    })

    const commitJson = await commitRes.json().catch(() => null)
    if (!commitRes.ok || !commitJson?.success) {
      throw new Error(commitJson?.error || 'Failed to save uploaded profile picture.')
    }

    return {
      avatarPath: commitJson.data?.avatarPath || originalPath,
      thumbnailPath: commitJson.data?.thumbnailPath ?? null,
    }
  }

  const handleSaveCroppedPicture = async () => {
    if (!loadedImage) return
    setUploading(true)
    setValidationError(null)

    try {
      const prepared = await renderOriginalAndThumbnail(loadedImage)
      const isPlaceholderSupabase =
        !process.env.NEXT_PUBLIC_SUPABASE_URL ||
        process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder.supabase.co')

      let savedResult: { avatarPath: string; thumbnailPath: string | null }

      if (isPlaceholderSupabase && prepared.originalBlob.size + prepared.thumbnailBlob.size <= 3_500_000) {
        const formData = new FormData()
        formData.append(
          'file',
          new File([prepared.originalBlob], prepared.originalName, { type: prepared.originalMime })
        )
        formData.append(
          'thumbnail',
          new File([prepared.thumbnailBlob], 'thumbnail.webp', { type: prepared.thumbnailMime })
        )
        const response = await fetch(`/api/employees/${userId}/avatar`, {
          method: 'POST',
          body: formData,
        })
        const json = await response.json().catch(() => null)
        if (!response.ok || !json?.success) {
          throw new Error(json?.error || 'Failed to upload profile picture.')
        }
        savedResult = {
          avatarPath: json.data?.avatarPath || null,
          thumbnailPath: json.data?.thumbnailPath ?? null,
        }
      } else {
        savedResult = await uploadViaSignedDirectFlow(prepared)
      }

      const wasReplaced = Boolean(avatarPath)
      setAvatarPath(savedResult.avatarPath)
      setThumbnailPath(savedResult.thumbnailPath)
      setImgLoadFailed(false)

      window.dispatchEvent(
        new CustomEvent(EMPLOYEE_AVATAR_UPDATED_EVENT, {
          detail: {
            userId,
            avatarPath: savedResult.avatarPath,
            thumbnailPath: savedResult.thumbnailPath,
          },
        })
      )
      toast(wasReplaced ? 'Profile picture replaced.' : 'Profile picture uploaded.', 'success')
      setCropModalOpen(false)
      setLoadedImage(null)
      router.refresh()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save profile picture.'
      setValidationError(msg)
      toast(msg, 'error')
    } finally {
      setUploading(false)
    }
  }

  /**
   * Controlled one-time client-side backfill for legacy employees who have an existing
   * avatar_path without avatar_thumbnail_path. Runs from the already-loaded profile portrait
   * (zero extra fetch, zero modification of original avatar_path, runs at most once per version).
   */
  const handlePortraitLoaded = async (e: React.SyntheticEvent<HTMLImageElement>) => {
    const currentAvatarPath = avatarPath
    if (
      !canManage ||
      !currentAvatarPath ||
      thumbnailPath ||
      backfillAttemptedRef.current === currentAvatarPath
    ) {
      return
    }
    backfillAttemptedRef.current = currentAvatarPath

    const imgEl = e.currentTarget
    if (imgEl.naturalWidth <= 0 || imgEl.naturalHeight <= 0) return

    try {
      const side = Math.min(imgEl.naturalWidth, imgEl.naturalHeight)
      const sx = (imgEl.naturalWidth - side) / 2
      const sy = (imgEl.naturalHeight - side) * 0.16

      const thumbResult = await generateThumbnailBlobFromRect({
        source: imgEl,
        sx,
        sy,
        size: side,
      })

      const thumbExt =
        thumbResult.mime === 'image/png' ? 'png' : thumbResult.mime === 'image/jpeg' ? 'jpg' : 'webp'

      const prepRes = await fetch(`/api/employees/${userId}/avatar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'prepare-thumbnail',
          expectedAvatarPath: currentAvatarPath,
          thumbnail: {
            name: `thumb.${thumbExt}`,
            type: thumbResult.mime,
            size: thumbResult.blob.size,
          },
        }),
      })
      const prepJson = await prepRes.json().catch(() => null)
      if (!prepRes.ok || !prepJson?.success || !prepJson?.data) return

      const { thumbnailPath: nextThumbPath, thumbnailContentType, thumbnailUpload } = prepJson.data
      const supabase = getSupabaseBrowserClient()
      const up = await supabase.storage
        .from(PROFILE_PICTURE_BUCKET)
        .uploadToSignedUrl(nextThumbPath, thumbnailUpload.token, thumbResult.blob, {
          contentType: thumbnailContentType,
          cacheControl: '31536000',
        })

      if (up.error) {
        await fetch(`/api/employees/${userId}/avatar`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'abort', paths: [nextThumbPath] }),
        }).catch(() => {})
        return
      }

      const commitRes = await fetch(`/api/employees/${userId}/avatar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'commit-thumbnail',
          expectedAvatarPath: currentAvatarPath,
          thumbnailPath: nextThumbPath,
        }),
      })
      const commitJson = await commitRes.json().catch(() => null)
      if (!commitRes.ok || !commitJson?.success) return

      setThumbnailPath(nextThumbPath)
      window.dispatchEvent(
        new CustomEvent(EMPLOYEE_AVATAR_UPDATED_EVENT, {
          detail: {
            userId,
            avatarPath: currentAvatarPath,
            thumbnailPath: nextThumbPath,
          },
        })
      )
    } catch {
      // Non-fatal silent backoff for legacy backfill
    }
  }

  const handleRemovePicture = async () => {
    setRemoving(true)
    try {
      const response = await fetch(`/api/employees/${userId}/avatar`, {
        method: 'DELETE',
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.success) {
        toast(result?.error || 'Failed to remove profile picture.', 'error')
        return
      }

      setAvatarPath(null)
      setThumbnailPath(null)
      setImgLoadFailed(false)
      setRemoveModalOpen(false)
      window.dispatchEvent(
        new CustomEvent(EMPLOYEE_AVATAR_UPDATED_EVENT, {
          detail: { userId, avatarPath: null, thumbnailPath: null },
        })
      )
      toast('Profile picture removed.', 'success')
      router.refresh()
    } catch {
      toast('Failed to remove profile picture.', 'error')
    } finally {
      setRemoving(false)
    }
  }

  const avatarSrc = !imgLoadFailed ? buildAvatarUrl(userId, avatarPath) : null
  const currentCropLayout = loadedImage ? computeLayout(loadedImage, zoom, offset) : null

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-5">
      {/* Passport 35:45 (7:9) Frame — uses original high-resolution image */}
      <div
        className="w-24 sm:w-28 rounded-erp-lg border-2 border-surface-border bg-slate-100 overflow-hidden shrink-0 shadow-xs relative flex items-center justify-center"
        style={{ aspectRatio: `${PASSPORT_ASPECT_WIDTH} / ${PASSPORT_ASPECT_HEIGHT}` }}
      >
        {avatarSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatarSrc}
            alt={`${employeeName} passport portrait`}
            onLoad={handlePortraitLoaded}
            onError={() => setImgLoadFailed(true)}
            className="w-full h-full object-cover select-none"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-brand/10 text-brand select-none p-2 text-center">
            <UserIcon className="w-8 h-8 text-brand/70 mb-1" />
            <span className="text-lg font-black leading-none">
              {employeeName.charAt(0).toUpperCase()}
            </span>
          </div>
        )}
      </div>

      {/* Details & Controls */}
      {(details || canManage) && (
        <div className="flex-1 min-w-0 space-y-3">
          {details}

          {canManage && (
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                onChange={handleFileSelected}
                className="hidden"
                aria-label="Upload profile picture file"
              />

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="gap-1.5"
                >
                  {avatarPath ? (
                    <>
                      <Camera className="w-3.5 h-3.5" />
                      <span>Replace Picture</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Profile Picture</span>
                    </>
                  )}
                </Button>

                {avatarPath && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setRemoveModalOpen(true)}
                    className="gap-1.5 text-danger hover:bg-danger/10 border-danger/30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </Button>
                )}
              </div>

              <p className="text-[11px] text-ink-muted leading-snug">
                Passport portrait (35:45 ratio) • JPG, JPEG, PNG, or WebP • Max {MAX_PROFILE_PICTURE_LABEL}
              </p>

              {validationError && !cropModalOpen && (
                <div className="inline-flex items-center gap-1.5 text-xs text-danger font-medium">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{validationError}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Passport Crop & Preview Modal */}
      <Modal
        isOpen={cropModalOpen}
        onClose={closeCropModal}
        title="Crop & Preview Profile Picture"
        description="Adjust framing to fit the 35:45 (7:9) passport portrait before saving."
        maxWidth="lg"
      >
        <div className="space-y-5">
          {validationError && (
            <div className="p-3 rounded-erp bg-danger/10 border border-danger/20 flex items-start gap-2 text-xs text-danger font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{validationError}</span>
            </div>
          )}

          {loadedImage && currentCropLayout && (
            <div className="flex flex-col md:flex-row items-center md:items-start justify-center gap-6">
              {/* Interactive Crop Box */}
              <div className="space-y-3 flex flex-col items-center">
                <div
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  style={{ width: CROP_FRAME_WIDTH, height: CROP_FRAME_HEIGHT }}
                  className="relative overflow-hidden rounded-erp-lg border-2 border-brand bg-slate-100 cursor-grab active:cursor-grabbing touch-none select-none shadow-sm"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={loadedImage.src}
                    alt="Crop source"
                    draggable={false}
                    style={{
                      position: 'absolute',
                      left: `${currentCropLayout.left}px`,
                      top: `${currentCropLayout.top}px`,
                      width: `${currentCropLayout.drawWidth}px`,
                      height: `${currentCropLayout.drawHeight}px`,
                      maxWidth: 'none',
                      maxHeight: 'none',
                    }}
                  />

                  {/* Passport Framing Guide Overlay */}
                  <div className="absolute inset-0 pointer-events-none border border-white/50">
                    <div className="absolute inset-x-0 top-1/3 border-t border-dashed border-white/40" />
                    <div className="absolute inset-x-0 top-2/3 border-t border-dashed border-white/40" />
                    <div className="absolute inset-y-0 left-1/3 border-l border-dashed border-white/40" />
                    <div className="absolute inset-y-0 left-2/3 border-l border-dashed border-white/40" />
                  </div>
                </div>

                {/* Zoom Controls */}
                <div className="w-full max-w-[245px] space-y-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleZoomChange(zoom - 0.15)}
                      className="p-1.5 rounded-erp border border-surface-border hover:bg-surface-muted text-ink-muted"
                      title="Zoom out"
                      aria-label="Zoom out"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={0.02}
                      value={zoom}
                      onChange={(e) => handleZoomChange(Number(e.target.value))}
                      className="flex-1 accent-brand cursor-pointer"
                      aria-label="Zoom level"
                    />
                    <button
                      type="button"
                      onClick={() => handleZoomChange(zoom + 0.15)}
                      className="p-1.5 rounded-erp border border-surface-border hover:bg-surface-muted text-ink-muted"
                      title="Zoom in"
                      aria-label="Zoom in"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-ink-muted">
                    <span>Drag image to reposition</span>
                    <button
                      type="button"
                      onClick={() => {
                        setZoom(1)
                        setOffset({ x: 0, y: 0 })
                      }}
                      className="inline-flex items-center gap-1 text-brand font-semibold hover:underline"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset
                    </button>
                  </div>
                </div>
              </div>

              {/* Live Passport Preview */}
              <div className="flex flex-col items-center space-y-2.5 bg-slate-50 border border-surface-border rounded-erp-lg p-4 w-full md:w-auto">
                <span className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  Passport Preview (35:45)
                </span>
                <canvas
                  ref={previewCanvasRef}
                  width={140}
                  height={180}
                  className="w-[140px] h-[180px] rounded-erp border border-surface-border shadow-xs bg-white"
                />
                <span className="text-[11px] text-ink-muted text-center">
                  7:9 Portrait Ratio • Max {MAX_PROFILE_PICTURE_LABEL}
                </span>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-surface-border flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            >
              Choose Different Image
            </Button>

            <div className="flex items-center gap-2 ml-auto">
              <Button
                type="button"
                variant="outline"
                onClick={closeCropModal}
                disabled={uploading}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleSaveCroppedPicture}
                loading={uploading}
                loadingText="Saving..."
              >
                Save Picture
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Remove Picture Confirmation Modal */}
      <Modal
        isOpen={removeModalOpen}
        onClose={() => !removing && setRemoveModalOpen(false)}
        title="Remove Profile Picture"
        maxWidth="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-ink-muted leading-relaxed">
            Are you sure you want to remove the profile picture for{' '}
            <strong className="text-ink">{employeeName}</strong>? The default avatar will be shown instead.
          </p>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRemoveModalOpen(false)}
              disabled={removing}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={handleRemovePicture}
              loading={removing}
              loadingText="Removing..."
            >
              Remove Picture
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
