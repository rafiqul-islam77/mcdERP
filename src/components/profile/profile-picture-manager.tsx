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
import {
  EMPLOYEE_AVATAR_UPDATED_EVENT,
  MAX_PROFILE_PICTURE_BYTES,
  PASSPORT_ASPECT_HEIGHT,
  PASSPORT_ASPECT_WIDTH,
  buildAvatarUrl,
  validateAvatarFileMetadata,
} from '@/lib/profile-picture/validation'

export { buildAvatarUrl }

const CROP_FRAME_WIDTH = 245 // 35 * 7
const CROP_FRAME_HEIGHT = 315 // 45 * 7
const EXPORT_WIDTH = 525 // 35 * 15 (7:9 exact passport portrait)
const EXPORT_HEIGHT = 675 // 45 * 15

interface LoadedCropImage {
  src: string
  element: HTMLImageElement
  naturalWidth: number
  naturalHeight: number
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp'
  originalName: string
}

function clampOffset(
  offset: number,
  drawnSize: number,
  frameSize: number
): number {
  const maxOffset = Math.max(0, (drawnSize - frameSize) / 2)
  return Math.max(-maxOffset, Math.min(maxOffset, offset))
}

export function ProfilePictureManager({
  userId,
  employeeName,
  initialAvatarPath,
  canManage,
  details,
}: {
  userId: string
  employeeName: string
  initialAvatarPath: string | null
  canManage: boolean
  details?: React.ReactNode
}) {
  const router = useRouter()
  const { toast } = useToast()

  const fileInputRef = React.useRef<HTMLInputElement | null>(null)
  const previewCanvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const dragStartRef = React.useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
  } | null>(null)

  const [avatarPath, setAvatarPath] = React.useState<string | null>(initialAvatarPath)
  const [imgLoadFailed, setImgLoadFailed] = React.useState(false)

  React.useEffect(() => {
    setAvatarPath(initialAvatarPath)
    setImgLoadFailed(false)
  }, [initialAvatarPath])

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
      const baseScale = Math.max(
        CROP_FRAME_WIDTH / img.naturalWidth,
        CROP_FRAME_HEIGHT / img.naturalHeight
      )
      const scale = baseScale * currentZoom
      const drawWidth = img.naturalWidth * scale
      const drawHeight = img.naturalHeight * scale
      const clampedX = clampOffset(currentOffset.x, drawWidth, CROP_FRAME_WIDTH)
      const clampedY = clampOffset(currentOffset.y, drawHeight, CROP_FRAME_HEIGHT)
      const left = (CROP_FRAME_WIDTH - drawWidth) / 2 + clampedX
      const top = (CROP_FRAME_HEIGHT - drawHeight) / 2 + clampedY

      return { scale, drawWidth, drawHeight, clampedX, clampedY, left, top }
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

  const renderCroppedBlob = async (img: LoadedCropImage): Promise<{ blob: Blob; mime: string }> => {
    const { left, top, drawWidth, drawHeight } = computeLayout(img, zoom, offset)
    const canvas = document.createElement('canvas')
    canvas.width = EXPORT_WIDTH
    canvas.height = EXPORT_HEIGHT

    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Unable to initialize image crop canvas.')
    }

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, EXPORT_WIDTH, EXPORT_HEIGHT)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    const scaleX = EXPORT_WIDTH / CROP_FRAME_WIDTH
    const scaleY = EXPORT_HEIGHT / CROP_FRAME_HEIGHT

    ctx.drawImage(
      img.element,
      left * scaleX,
      top * scaleY,
      drawWidth * scaleX,
      drawHeight * scaleY
    )

    const encode = (mime: string, quality?: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality))

    let targetMime: string = img.mimeType
    let blob = await encode(targetMime, targetMime === 'image/png' ? undefined : 0.88)

    // Ensure cropped output remains strictly <= 1 MB (even for lossless PNG sources)
    if (blob && blob.size > MAX_PROFILE_PICTURE_BYTES) {
      targetMime = 'image/webp'
      blob = await encode('image/webp', 0.85)
    }
    if (blob && blob.size > MAX_PROFILE_PICTURE_BYTES) {
      targetMime = 'image/jpeg'
      blob = await encode('image/jpeg', 0.82)
    }

    if (!blob || blob.size === 0) {
      throw new Error('Failed to generate cropped image.')
    }
    if (blob.size > MAX_PROFILE_PICTURE_BYTES) {
      throw new Error('Processed image still exceeds 1 MB. Please choose a smaller image.')
    }

    return { blob, mime: targetMime }
  }

  const handleSaveCroppedPicture = async () => {
    if (!loadedImage) return
    setUploading(true)
    setValidationError(null)

    try {
      const { blob, mime } = await renderCroppedBlob(loadedImage)
      const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
      const formData = new FormData()
      formData.append('file', new File([blob], `passport-avatar.${ext}`, { type: mime }))

      const response = await fetch(`/api/employees/${userId}/avatar`, {
        method: 'POST',
        body: formData,
      })

      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.success) {
        const errMsg = result?.error || 'Failed to upload profile picture.'
        setValidationError(errMsg)
        toast(errMsg, 'error')
        return
      }

      const nextAvatarPath = result.data?.avatarPath || null
      setAvatarPath(nextAvatarPath)
      setImgLoadFailed(false)
      window.dispatchEvent(
        new CustomEvent(EMPLOYEE_AVATAR_UPDATED_EVENT, {
          detail: { userId, avatarPath: nextAvatarPath },
        })
      )
      toast(avatarPath ? 'Profile picture replaced.' : 'Profile picture uploaded.', 'success')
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
      setImgLoadFailed(false)
      setRemoveModalOpen(false)
      window.dispatchEvent(
        new CustomEvent(EMPLOYEE_AVATAR_UPDATED_EVENT, {
          detail: { userId, avatarPath: null },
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
      {/* Passport 35:45 (7:9) Frame */}
      <div
        className="w-24 sm:w-28 rounded-erp-lg border-2 border-surface-border bg-slate-100 overflow-hidden shrink-0 shadow-xs relative flex items-center justify-center"
        style={{ aspectRatio: `${PASSPORT_ASPECT_WIDTH} / ${PASSPORT_ASPECT_HEIGHT}` }}
      >
        {avatarSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatarSrc}
            alt={`${employeeName} passport portrait`}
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
                Passport portrait (35:45 ratio) • JPG, JPEG, PNG, or WebP • Max 1 MB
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
                  7:9 Portrait Ratio • Max 1 MB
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
