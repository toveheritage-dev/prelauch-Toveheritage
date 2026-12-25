import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { env } from '../config/env'
import { AppError } from '../utils/AppError'

const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
])

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
}

const DEFAULT_SUPABASE_BUCKET = 'tove-heritage-media'

export type UploadImageScope = 'artists' | 'artworks' | 'story' | 'general'

export interface UploadedImageResult {
  url: string
  storage: 'supabase' | 'local'
  path: string
  mimeType: string
  sizeBytes: number
  originalName: string
}

export function getLocalUploadsRoot(): string {
  return path.resolve(process.cwd(), 'uploads')
}

function sanitizeScope(scope?: string): UploadImageScope {
  if (scope === 'artists' || scope === 'artworks' || scope === 'story') {
    return scope
  }
  return 'general'
}

export function validateImageUploadFile(file: {
  mimetype: string
  size: number
  originalname: string
}): { ext: string; normalizedMime: string } {
  const normalizedMime = (file.mimetype || '').toLowerCase().trim()
  if (!ALLOWED_IMAGE_MIME_TYPES.has(normalizedMime)) {
    throw new AppError(
      'Only PNG, JPG/JPEG, and WebP images are supported',
      400,
      'INVALID_IMAGE_TYPE'
    )
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    throw new AppError('Uploaded image file is empty', 400, 'EMPTY_IMAGE_FILE')
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new AppError(
      'Image exceeds the 10 MB maximum file size',
      400,
      'IMAGE_TOO_LARGE'
    )
  }

  const ext = MIME_TO_EXT[normalizedMime] || 'jpg'
  return { ext, normalizedMime }
}

async function tryUploadToSupabaseStorage(params: {
  buffer: Buffer
  objectPath: string
  contentType: string
}): Promise<string | null> {
  const supabaseUrl = (process.env.SUPABASE_URL ?? env.SUPABASE_URL ?? '')
    .trim()
    .replace(/\/+$/, '')
  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    env.SUPABASE_SERVICE_ROLE_KEY ??
    ''
  ).trim()

  if (!supabaseUrl || !serviceKey) {
    return null
  }

  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || DEFAULT_SUPABASE_BUCKET).trim()
  const uploadUrl = `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${params.objectPath}`

  const doUpload = async () =>
    fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': params.contentType,
        'x-upsert': 'true',
      },
      body: new Uint8Array(params.buffer),
    })

  let response = await doUpload()

  if (response.status === 404 || response.status === 400) {
    // Auto-create public bucket if Supabase Storage bucket does not exist yet
    const bucketRes = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: bucket,
        name: bucket,
        public: true,
        file_size_limit: MAX_IMAGE_BYTES,
        allowed_mime_types: Array.from(ALLOWED_IMAGE_MIME_TYPES),
      }),
    })
    if (bucketRes.ok || bucketRes.status === 409) {
      response = await doUpload()
    }
  }

  if (!response.ok) {
    return null
  }

  return `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${params.objectPath}`
}

async function saveToLocalUploads(params: {
  buffer: Buffer
  scope: UploadImageScope
  filename: string
}): Promise<string> {
  const targetDir = path.join(getLocalUploadsRoot(), params.scope)
  await fs.mkdir(targetDir, { recursive: true })
  const diskPath = path.join(targetDir, params.filename)
  await fs.writeFile(diskPath, params.buffer)
  return `/uploads/${params.scope}/${params.filename}`
}

export async function storeUploadedImage(
  file: Express.Multer.File,
  rawScope?: string
): Promise<UploadedImageResult> {
  const { ext, normalizedMime } = validateImageUploadFile({
    mimetype: file.mimetype,
    size: file.size,
    originalname: file.originalname,
  })

  const scope = sanitizeScope(rawScope)
  const filename = `${Date.now()}-${randomUUID().slice(0, 12)}.${ext}`
  const objectPath = `${scope}/${filename}`

  try {
    const supabasePublicUrl = await tryUploadToSupabaseStorage({
      buffer: file.buffer,
      objectPath,
      contentType: normalizedMime,
    })

    if (supabasePublicUrl) {
      return {
        url: supabasePublicUrl,
        storage: 'supabase',
        path: objectPath,
        mimeType: normalizedMime,
        sizeBytes: file.size,
        originalName: file.originalname,
      }
    }
  } catch (err) {
    console.warn(
      '[UploadService] Supabase Storage unavailable, falling back cleanly to local /uploads:',
      err instanceof Error ? err.message : String(err)
    )
  }

  const localUrl = await saveToLocalUploads({
    buffer: file.buffer,
    scope,
    filename,
  })

  return {
    url: localUrl,
    storage: 'local',
    path: objectPath,
    mimeType: normalizedMime,
    sizeBytes: file.size,
    originalName: file.originalname,
  }
}
