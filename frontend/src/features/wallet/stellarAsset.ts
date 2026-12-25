/**
 * Deterministic 12-char alphanumeric Stellar classic asset code
 * matching backend `deriveCertificateAssetCode` identically.
 */
export function deriveCertificateAssetCode(artworkId: string): string {
  let h1 = 2166136261
  let h2 = 374761393

  for (let i = 0; i < artworkId.length; i += 1) {
    const code = artworkId.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 16777619)
    h2 ^= code + i * 31
    h2 = Math.imul(h2, 2246822519)
  }

  const part1 = (h1 >>> 0).toString(36).toUpperCase()
  const part2 = (h2 >>> 0).toString(36).toUpperCase()
  return `THC${part1}${part2}`.replace(/[^A-Z0-9]/g, '').slice(0, 12)
}

/**
 * Safely truncates text for Stellar Memo.text to at most 28 UTF-8 bytes.
 */
export function truncateStellarMemoText(rawText: string, maxBytes = 28): string {
  const cleaned = rawText.trim()
  if (!cleaned) return 'TH-ESCROW'
  const encoder = new TextEncoder()
  if (encoder.encode(cleaned).length <= maxBytes) {
    return cleaned
  }
  let result = ''
  let bytesUsed = 0
  for (const ch of cleaned) {
    const charBytes = encoder.encode(ch).length
    if (bytesUsed + charBytes > maxBytes) break
    result += ch
    bytesUsed += charBytes
  }
  return result || 'TH-ESCROW'
}

/**
 * Formats a numeric or comma-formatted payment amount to Stellar's 7-decimal ASCII string (e.g. "9015.0000000").
 */
export function formatStellarAmount(amount: number | string): string {
  const sanitized =
    typeof amount === 'string'
      ? amount.replace(/,/g, '').replace(/\s+/g, '').trim()
      : amount
  const numeric = Number(sanitized)
  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new Error(`Invalid Stellar payment amount: "${String(amount)}"`)
  }
  return numeric.toFixed(7)
}

export function resolveQuotationMemoText(quotationId: string, quotationCode?: string | null): string {
  const candidate =
    quotationCode?.trim() ||
    `TH-${quotationId.replace(/[^A-Za-z0-9]/g, '').slice(-10).toUpperCase()}`
  return truncateStellarMemoText(candidate, 28)
}
