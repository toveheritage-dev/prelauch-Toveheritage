import { useRef, useState, type DragEvent } from 'react'
import { ArrowLeft, ArrowRight, ImagePlus, Trash2, Upload } from 'lucide-react'
import { uploadsApi } from '../../services/heritageApi'
import { resolveMediaUrl } from '../../utils/media'

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp'])
const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024

function validateLocalImageFile(file: File): string | null {
  if (!ALLOWED_TYPES.has(file.type.toLowerCase())) {
    return `"${file.name}": Only PNG, JPG/JPEG, and WebP images are allowed.`
  }
  if (file.size <= 0) {
    return `"${file.name}": File appears to be empty.`
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return `"${file.name}": Image exceeds the 10 MB limit.`
  }
  return null
}

interface SingleImageUploadFieldProps {
  label: string
  value: string
  scope: 'artists' | 'artworks' | 'story' | 'general'
  variant?: 'portrait' | 'artwork'
  required?: boolean
  helperText?: string
  onChange: (url: string) => void
}

export function SingleImageUploadField({
  label,
  value,
  scope,
  variant = 'artwork',
  required = false,
  helperText,
  onChange,
}: SingleImageUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return
    const validationError = validateLocalImageFile(file)
    if (validationError) {
      setErrorMsg(validationError)
      return
    }

    setErrorMsg(null)
    setUploading(true)
    try {
      const uploaded = await uploadsApi.uploadImage(file, scope)
      onChange(uploaded.url)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload image file')
    } finally {
      setUploading(false)
    }
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setDragging(false)
    const file = e.dataTransfer.files?.[0]
    void handleFileSelected(file)
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-[10px] uppercase tracking-[0.16em] text-[#888888]">
          {label} {required && '*'}
        </label>
        {helperText && <span className="text-[10px] text-[#666666]">{helperText}</span>}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          void handleFileSelected(f)
        }}
      />

      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`border rounded-xl p-4 transition-colors bg-[#0B0B0B] ${
          dragging
            ? 'border-white bg-[#121212]'
            : 'border-[#242424] hover:border-[#3A3A3A]'
        }`}
      >
        {value ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            {variant === 'portrait' ? (
              <div className="w-20 h-20 rounded-full overflow-hidden border border-[#323232] bg-[#161616] shrink-0 mx-auto sm:mx-0">
                <img
                  src={resolveMediaUrl(value)}
                  alt={label}
                  className="w-full h-full object-cover grayscale"
                />
              </div>
            ) : (
              <div className="th-art-mat w-28 h-24 bg-white p-1.5 border border-[#2A2A2A] shrink-0 flex items-center justify-center mx-auto sm:mx-0">
                <img
                  src={resolveMediaUrl(value)}
                  alt={label}
                  className="max-w-full max-h-full object-contain"
                />
              </div>
            )}

            <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
              <p className="text-[11px] font-mono text-[#CCCCCC] truncate">
                Uploaded image ready
              </p>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#333333] px-3.5 py-1.5 text-[11px] text-white hover:border-white cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3 h-3" />
                  <span>{uploading ? 'Uploading...' : 'Replace File'}</span>
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => onChange('')}
                  className="inline-flex items-center gap-1 rounded-full border border-red-900/60 px-3 py-1.5 text-[11px] text-red-300 hover:border-red-500 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Remove</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="w-full py-5 flex flex-col items-center justify-center gap-2 text-center cursor-pointer disabled:opacity-50"
          >
            <div className="w-10 h-10 rounded-full border border-[#2A2A2A] bg-[#0B0B0B] flex items-center justify-center text-[#A3A3A3]">
              <ImagePlus className="w-4 h-4" />
            </div>
            <p className="text-xs text-white font-medium">
              {uploading ? 'Uploading image...' : 'Click to upload or drag & drop image'}
            </p>
            <p className="text-[10px] font-mono text-[#737373]">
              PNG, JPG, or WebP · Max 10 MB
            </p>
          </button>
        )}
      </div>

      {errorMsg && (
        <p className="text-[11px] text-red-400 font-mono">{errorMsg}</p>
      )}
    </div>
  )
}

interface MultiImageUploadFieldProps {
  label: string
  values: string[]
  scope?: 'story' | 'artworks' | 'general'
  onChange: (urls: string[]) => void
}

export function MultiImageUploadField({
  label,
  values,
  scope = 'story',
  onChange,
}: MultiImageUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    const files = Array.from(fileList)

    for (const f of files) {
      const err = validateLocalImageFile(f)
      if (err) {
        setErrorMsg(err)
        return
      }
    }

    setErrorMsg(null)
    setUploading(true)
    try {
      const uploaded = await uploadsApi.uploadImages(files, scope)
      const nextUrls = [...values, ...uploaded.map((item) => item.url)]
      onChange(nextUrls)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload story images')
    } finally {
      setUploading(false)
    }
  }

  const moveItem = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= values.length) return
    const next = [...values]
    const [moved] = next.splice(fromIdx, 1)
    next.splice(toIdx, 0, moved)
    onChange(next)
  }

  return (
    <div className="border border-[#242424] bg-[#0B0B0B] rounded-xl p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10px] uppercase tracking-[0.16em] text-[#A3A3A3]">
          {label} ({values.length})
        </span>
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#333333] bg-[#0B0B0B] px-3.5 py-1.5 text-[11px] text-white hover:border-white cursor-pointer disabled:opacity-50"
        >
          <Upload className="w-3 h-3" />
          <span>{uploading ? 'Uploading...' : 'Upload Story Images'}</span>
        </button>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const list = e.target.files
          void handleFilesSelected(list).finally(() => {
            e.target.value = ''
          })
        }}
      />

      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDragging(false)
          void handleFilesSelected(e.dataTransfer.files)
        }}
        className={`border border-dashed rounded-xl p-4 transition-colors ${
          dragging ? 'border-white bg-[#121212]' : 'border-[#242424] bg-[#121212]'
        }`}
      >
        {values.length === 0 ? (
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="w-full py-4 text-center space-y-1.5 cursor-pointer"
          >
            <p className="text-xs text-[#CCCCCC]">
              {uploading
                ? 'Uploading Story Pictures...'
                : 'Drag & drop multiple detail images here, or click to select'}
            </p>
            <p className="text-[10px] font-mono text-[#666666]">
              PNG, JPG, WebP · Carousel slides can be reordered after upload
            </p>
          </button>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {values.map((imgUrl, idx) => (
              <div
                key={`story-upload-${idx}-${imgUrl}`}
                className="bg-[#121212] border border-[#242424] rounded-lg p-2 space-y-2"
              >
                <div className="th-art-mat relative aspect-[4/3] bg-white p-1 overflow-hidden flex items-center justify-center">
                  <img
                    src={resolveMediaUrl(imgUrl)}
                    alt={`Story plate ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <span className="th-photo-keep absolute top-1.5 left-1.5 px-1.5 py-0.5 bg-black/80 text-white text-[9px] font-mono">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveItem(idx, idx - 1)}
                      aria-label={`Move slide ${idx + 1} left`}
                      className="p-1 rounded border border-[#262626] text-[#A3A3A3] hover:text-white disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowLeft className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === values.length - 1}
                      onClick={() => moveItem(idx, idx + 1)}
                      aria-label={`Move slide ${idx + 1} right`}
                      className="p-1 rounded border border-[#262626] text-[#A3A3A3] hover:text-white disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onChange(values.filter((_, i) => i !== idx))}
                    aria-label={`Remove story slide ${idx + 1}`}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-900/60 text-[10px] text-red-300 hover:border-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {errorMsg && <p className="text-[11px] text-red-400 font-mono">{errorMsg}</p>}
    </div>
  )
}
