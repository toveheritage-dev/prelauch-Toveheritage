function resolveApiOrigin(): string | null {
  const rawUrl = import.meta.env.VITE_API_URL?.trim()
  if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
    return null
  }
  try {
    return new URL(rawUrl).origin
  } catch {
    return null
  }
}

export function resolveMediaUrl(path?: string | null): string {
  if (!path) return '/assets/art-the-lovers.jpg'
  if (
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('data:')
  ) {
    return path
  }
  if (path.startsWith('/uploads/')) {
    const apiOrigin = resolveApiOrigin()
    return apiOrigin ? `${apiOrigin}${path}` : path
  }
  if (path.startsWith('/')) {
    return path
  }
  return `/${path}`
}

export function shortenStellarKey(key?: string | null): string {
  if (!key) return 'Not Bound'
  if (key.length <= 14) return key
  return `${key.slice(0, 6)}...${key.slice(-4)}`
}

export function formatUsdc(amount: string | number | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return '0.00'
  const num = Number(amount)
  if (Number.isNaN(num)) return String(amount)
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

/**
 * Generates a valid 56-character Base32 Stellar public key (G + 55 [A-Z2-7] chars)
 * for UI placeholder Freighter connection prior to Step 4 Stellar SDK signing.
 */
export function generateMockStellarPublicKey(seed = ''): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let hash = 2166136261
  const source = seed || String(Date.now())
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }

  let result = 'G'
  let state = Math.abs(hash) || 1337
  for (let i = 0; i < 55; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    result += alphabet[state % alphabet.length]
  }
  return result
}
