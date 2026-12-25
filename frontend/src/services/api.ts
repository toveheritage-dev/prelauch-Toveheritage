const TOKEN_STORAGE_KEY = 'tove_heritage_jwt_token'

function normalizeApiBaseUrl(rawUrl?: string): string {
  const trimmed = rawUrl?.trim().replace(/\/+$/, '')
  if (trimmed) {
    return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`
  }
  if (typeof window !== 'undefined') {
    return `${window.location.origin}/api`
  }
  return '/api'
}

export const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_URL)

export interface ApiErrorDetail {
  path?: string
  message: string
}

export class ApiError extends Error {
  public readonly status: number
  public readonly code: string
  public readonly details?: unknown

  constructor(
    message: string,
    status = 500,
    code = 'API_ERROR',
    details?: unknown
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

type UnauthorizedListener = () => void
type ApiErrorListener = (error: ApiError) => void

const unauthorizedListeners = new Set<UnauthorizedListener>()
const errorListeners = new Set<ApiErrorListener>()

export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener)
  return () => {
    unauthorizedListeners.delete(listener)
  }
}

export function onApiError(listener: ApiErrorListener): () => void {
  errorListeners.add(listener)
  return () => {
    errorListeners.delete(listener)
  }
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY)
  } catch {
    return null
  }
}

export function setAuthToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token)
  } catch {
    // Ignore storage unavailability
  }
}

export function clearAuthToken(): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY)
  } catch {
    // Ignore storage unavailability
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  query?: Record<string, string | number | boolean | undefined | null>
  skipAuth?: boolean
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>
): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const url = new URL(`${API_BASE_URL}${cleanPath}`)

  if (query) {
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value))
      }
    })
  }
  return url.toString()
}

interface BackendJsonEnvelope<T> {
  success: boolean
  data?: T
  error?: {
    code?: string
    message?: string
    details?: unknown
  }
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, skipAuth = false } = options
  const url = buildUrl(path, query)

  // Request Interceptor: auto-attach JWT Bearer token from localStorage
    const headers: Record<string, string> = {
    Accept: 'application/json',
  }

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData

  if (body !== undefined && !isFormData) {
    headers['Content-Type'] = 'application/json'
  }

  if (!skipAuth) {
    const token = getAuthToken()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  }

  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? (body as FormData)
            : JSON.stringify(body),
    })
  } catch {
    const networkErr = new ApiError(
      'Unable to connect to Tove Heritage backend API. Verify the server is running.',
      0,
      'NETWORK_ERROR'
    )
    errorListeners.forEach((fn) => fn(networkErr))
    throw networkErr
  }

  let parsed: BackendJsonEnvelope<T> | null = null
  try {
    parsed = (await response.json()) as BackendJsonEnvelope<T>
  } catch {
    parsed = null
  }

  // Global Response & Error Interceptor
  if (!response.ok || !parsed?.success) {
    const errCode = parsed?.error?.code || 'HTTP_ERROR'
    const errMessage =
      parsed?.error?.message || `Request failed with status ${response.status}`
    const apiErr = new ApiError(
      errMessage,
      response.status,
      errCode,
      parsed?.error?.details
    )

    if (response.status === 401 && !skipAuth) {
      clearAuthToken()
      unauthorizedListeners.forEach((fn) => fn())
    }

    errorListeners.forEach((fn) => fn(apiErr))
    throw apiErr
  }

  return parsed.data as T
}

export const api = {
  get: <T>(
    path: string,
    query?: Record<string, string | number | boolean | undefined | null>
  ) => request<T>(path, { method: 'GET', query }),

  post: <T>(path: string, body?: unknown, options?: { skipAuth?: boolean }) =>
    request<T>(path, { method: 'POST', body, skipAuth: options?.skipAuth }),

  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body }),

  upload: <T>(path: string, formData: FormData) =>
    request<T>(path, { method: 'POST', body: formData }),

  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
}
