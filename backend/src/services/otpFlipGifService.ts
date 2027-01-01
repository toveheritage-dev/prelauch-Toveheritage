import { Resvg } from '@resvg/resvg-js'

interface GifencStream {
  bytesView: () => Uint8Array
}

interface GifencModule {
  GIFEncoder: (opts?: { initialCapacity?: number; auto?: boolean }) => {
    stream: GifencStream
    writeFrame: (
      index: Uint8Array,
      width: number,
      height: number,
      opts?: {
        transparent?: boolean
        transparentIndex?: number
        delay?: number
        palette?: number[][] | null
        repeat?: number
        colorDepth?: number
        dispose?: number
      }
    ) => void
    finish: () => void
    bytes: () => Uint8Array
  }
  quantize: (rgba: Uint8Array, maxColors: number, opts?: { format?: string }) => number[][]
  applyPalette: (rgba: Uint8Array, palette: number[][], format?: string) => Uint8Array
}

// gifenc v1 ships CJS bundle without bundled .d.ts declarations
const { GIFEncoder, quantize, applyPalette } = require('gifenc') as GifencModule

const WIDTH = 520
const HEIGHT = 300

const CARD_COUNT = 6
const CARD_W = 72
const CARD_H = 106
const HALF_H = CARD_H / 2 // 53
const CARD_GAP = 8
const START_X = (WIDTH - (CARD_COUNT * CARD_W + (CARD_COUNT - 1) * CARD_GAP)) / 2 // 24
const CARD_Y = 92

const TILE_TOP = 70
const TILE_CARD_OFFSET_Y = CARD_Y - TILE_TOP // 22
const TILE_H = CARD_H + TILE_CARD_OFFSET_Y // 128

const STEPS_PER_HALF = 2
const FRAMES_PER_CARD = STEPS_PER_HALF * 2 // 4 animation steps per card
const CARD_STAGGER = 2
const TOTAL_ANIM_TICKS = (CARD_COUNT - 1) * CARD_STAGGER + FRAMES_PER_CARD // 14

type CardTheme = 'dark' | 'light'

interface CachedFlipAssets {
  bgRgba: Uint8Array
  bgIndexed: Uint8Array
  ringsOverlayRgba: Uint8Array
  cardSprites: Map<string, Uint8Array>
  settledTileIndexed: Uint8Array[] // 6 slots * 10 digits = 60 pre-indexed (72x128) tiles
  sharedPalette: number[][]
}

let cachedAssets: CachedFlipAssets | null = null

const NO_FONT_RESVG_OPTIONS = {
  font: { loadSystemFonts: false },
  logLevel: 'off' as const,
}

const FONT_RESVG_OPTIONS = {
  font: {
    loadSystemFonts: true,
    sansSerifFamily: 'Montserrat',
    defaultFontFamily: 'Montserrat',
  },
  logLevel: 'off' as const,
}

function renderSvgToExactRgba(
  svg: string,
  expectedWidth: number,
  expectedHeight: number,
  withSystemFonts: boolean
): Uint8Array {
  const resvg = new Resvg(svg, withSystemFonts ? FONT_RESVG_OPTIONS : NO_FONT_RESVG_OPTIONS)
  const rendered = resvg.render()
  const pixelLen = expectedWidth * expectedHeight * 4
  if (rendered.width !== expectedWidth || rendered.height !== expectedHeight) {
    throw new Error(
      `Unexpected raster dimensions (${rendered.width}x${rendered.height} != ${expectedWidth}x${expectedHeight})`
    )
  }
  const out = new Uint8Array(pixelLen)
  out.set(rendered.pixels.subarray(0, pixelLen))
  return out
}

function buildBackgroundSvg(): string {
  const shadowRects: string[] = []
  for (let i = 0; i < CARD_COUNT; i += 1) {
    const cx = START_X + i * (CARD_W + CARD_GAP)
    shadowRects.push(
      `<rect x="${cx + 4}" y="${CARD_Y + 5}" width="${CARD_W}" height="${CARD_H}" rx="8" fill="#162024" />`
    )
  }

  // Crisp flat hanging dark net mesh + knots below the beige net tape (no noisy gradients -> compact LZW)
  const netLines: string[] = []
  const knotDots: string[] = []
  const xCoords: number[] = []
  for (let x = 22; x < WIDTH; x += 42) {
    xCoords.push(x)
    netLines.push(
      `<line x1="${x}" y1="150" x2="${x - 4}" y2="${HEIGHT}" stroke="#141A1B" stroke-width="2" />`
    )
  }
  const yRows = [174, 210, 246, 282]
  for (const y of yRows) {
    const shift = Math.round(((y - 150) / (HEIGHT - 150)) * -4)
    netLines.push(
      `<line x1="0" y1="${y}" x2="${WIDTH}" y2="${y}" stroke="#141A1B" stroke-width="2" />`
    )
    for (const x of xCoords) {
      knotDots.push(`<circle cx="${x + shift}" cy="${y}" r="2.5" fill="#141A1B" />`)
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <rect width="${WIDTH}" height="150" fill="#215E99" />
  <rect x="0" y="150" width="${WIDTH}" height="${HEIGHT - 150}" fill="#1A4E82" />
  ${netLines.join('\n  ')}
  ${knotDots.join('\n  ')}
  <rect x="0" y="150" width="${WIDTH}" height="4" fill="#162024" />
  <rect x="0" y="108" width="${WIDTH}" height="42" fill="#D9D3C2" />
  <rect x="0" y="144" width="${WIDTH}" height="6" fill="#C9C2B0" />
  <line x1="0" y1="114" x2="${WIDTH}" y2="114" stroke="#AAA493" stroke-width="1" />
  <line x1="0" y1="143" x2="${WIDTH}" y2="143" stroke="#AAA493" stroke-width="1" />
  ${shadowRects.join('\n  ')}
</svg>`
}

function buildRingsOverlaySvg(): string {
  const holesAndRings: string[] = []
  for (let i = 0; i < CARD_COUNT; i += 1) {
    const cx = START_X + i * (CARD_W + CARD_GAP)
    const leftHoleX = cx + 18
    const rightHoleX = cx + CARD_W - 18
    const holeY = CARD_Y + 13

    for (const hx of [leftHoleX, rightHoleX]) {
      holesAndRings.push(
        `<circle cx="${hx}" cy="${holeY}" r="4.2" fill="#596164" />`,
        `<circle cx="${hx}" cy="${holeY + 0.5}" r="2.6" fill="#3B4245" />`,
        `<path d="M ${hx - 8} ${CARD_Y + 6} C ${hx - 9} ${CARD_Y - 19}, ${hx + 9} ${CARD_Y - 19}, ${hx + 7} ${holeY - 1}" fill="none" stroke="#8C9599" stroke-width="3.2" stroke-linecap="round" />`,
        `<path d="M ${hx - 8} ${CARD_Y + 5} C ${hx - 9} ${CARD_Y - 19}, ${hx + 9} ${CARD_Y - 19}, ${hx + 7} ${holeY - 1}" fill="none" stroke="#C9D0D3" stroke-width="2" stroke-linecap="round" />`
      )
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  ${holesAndRings.join('\n  ')}
</svg>`
}

/**
 * Renders all 20 card sprites (digits 0..9 in dark & light themes) in ONE Resvg pass
 * so system fonts are loaded only once on startup.
 */
function buildDigitSpriteSheetSvg(): string {
  const sheetW = CARD_W * 10
  const sheetH = CARD_H * 2
  const cells: string[] = []
  const themes: CardTheme[] = ['dark', 'light']

  themes.forEach((theme, rowIdx) => {
    const oy = rowIdx * CARD_H
    const topFill = theme === 'dark' ? '#121516' : '#F6F6F2'
    const bottomFill = theme === 'dark' ? '#0B0D0E' : '#ECECE6'
    const fg = theme === 'dark' ? '#F2F2EE' : '#0D0F10'
    const borderColor = theme === 'dark' ? '#1E2224' : '#D4D4CD'

    for (let d = 0; d < 10; d += 1) {
      const ox = d * CARD_W
      const clipId = `c_${rowIdx}_${d}`
      cells.push(`
      <g transform="translate(${ox}, ${oy})">
        <clipPath id="${clipId}">
          <rect x="0" y="0" width="${CARD_W}" height="${CARD_H}" rx="8" ry="8" />
        </clipPath>
        <g clip-path="url(#${clipId})">
          <rect x="0" y="0" width="${CARD_W}" height="${HALF_H}" fill="${topFill}" />
          <rect x="0" y="${HALF_H}" width="${CARD_W}" height="${HALF_H}" fill="${bottomFill}" />
          <rect x="0.5" y="0.5" width="${CARD_W - 1}" height="${CARD_H - 1}" rx="7.5" fill="none" stroke="${borderColor}" stroke-width="1" />
          <text x="${CARD_W / 2}" y="${HALF_H + 22}" text-anchor="middle" fill="${fg}" font-family="Montserrat, DejaVu Sans, Liberation Sans, Arial, sans-serif" font-size="60" font-weight="700" letter-spacing="-1">${d}</text>
          <rect x="0" y="${HALF_H - 0.5}" width="${CARD_W}" height="1" fill="#000000" />
          <rect x="0" y="${HALF_H - 6}" width="3" height="12" fill="#000000" />
          <rect x="${CARD_W - 3}" y="${HALF_H - 6}" width="3" height="12" fill="#000000" />
        </g>
      </g>`)
    }
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="${sheetH}" viewBox="0 0 ${sheetW} ${sheetH}">
  ${cells.join('\n  ')}
</svg>`
}

function getCardKey(theme: CardTheme, digit: string): string {
  return `${theme}:${digit}`
}

function extractPatch(
  src: Uint8Array,
  srcW: number,
  sx: number,
  sy: number,
  patchW: number,
  patchH: number
): Uint8Array {
  const out = new Uint8Array(patchW * patchH * 4)
  for (let row = 0; row < patchH; row += 1) {
    const srcOffset = ((sy + row) * srcW + sx) * 4
    out.set(src.subarray(srcOffset, srcOffset + patchW * 4), row * patchW * 4)
  }
  return out
}

function compositeRgbaPatch(
  dst: Uint8Array,
  dstW: number,
  src: Uint8Array,
  srcW: number,
  dx: number,
  dy: number,
  sx: number,
  sy: number,
  copyW: number,
  copyH: number
): void {
  for (let row = 0; row < copyH; row += 1) {
    const dstRowOffset = ((dy + row) * dstW + dx) * 4
    const srcRowOffset = ((sy + row) * srcW + sx) * 4
    for (let col = 0; col < copyW; col += 1) {
      const si = srcRowOffset + col * 4
      const sa = src[si + 3]
      if (sa === 0) continue

      const di = dstRowOffset + col * 4
      if (sa === 255) {
        dst[di] = src[si]
        dst[di + 1] = src[si + 1]
        dst[di + 2] = src[si + 2]
        dst[di + 3] = 255
      } else {
        const inv = 255 - sa
        dst[di] = (src[si] * sa + dst[di] * inv + 127) >> 8
        dst[di + 1] = (src[si + 1] * sa + dst[di + 1] * inv + 127) >> 8
        dst[di + 2] = (src[si + 2] * sa + dst[di + 2] * inv + 127) >> 8
        dst[di + 3] = 255
      }
    }
  }
}

function compositeFlippingHalfIntoTile(
  tile: Uint8Array,
  src: Uint8Array,
  destTopY: number,
  srcStartRow: number,
  scaledH: number,
  shade: number
): void {
  const shadeInt = Math.round(shade * 256)
  for (let row = 0; row < scaledH; row += 1) {
    const srcY = srcStartRow + Math.min(HALF_H - 1, Math.floor((row * HALF_H) / scaledH))
    const dstRowOffset = (destTopY + row) * CARD_W * 4
    const srcRowOffset = srcY * CARD_W * 4
    for (let col = 0; col < CARD_W; col += 1) {
      const si = srcRowOffset + col * 4
      const sa = src[si + 3]
      if (sa === 0) continue

      const di = dstRowOffset + col * 4
      const sr = (src[si] * shadeInt) >> 8
      const sg = (src[si + 1] * shadeInt) >> 8
      const sb = (src[si + 2] * shadeInt) >> 8

      if (sa === 255) {
        tile[di] = sr
        tile[di + 1] = sg
        tile[di + 2] = sb
        tile[di + 3] = 255
      } else {
        const inv = 255 - sa
        tile[di] = (sr * sa + tile[di] * inv + 127) >> 8
        tile[di + 1] = (sg * sa + tile[di + 1] * inv + 127) >> 8
        tile[di + 2] = (sb * sa + tile[di + 2] * inv + 127) >> 8
        tile[di + 3] = 255
      }
    }
  }
}

function drawTileHorizontalSeam(tile: Uint8Array, y: number): void {
  const rowOffset = y * CARD_W * 4
  for (let col = 0; col < CARD_W; col += 1) {
    const di = rowOffset + col * 4
    tile[di] = 0
    tile[di + 1] = 0
    tile[di + 2] = 0
    tile[di + 3] = 255
  }
}

function renderCardTileRgba(
  tile: Uint8Array,
  bgRgba: Uint8Array,
  ringsOverlayRgba: Uint8Array,
  cardSprites: Map<string, Uint8Array>,
  cardIndex: number,
  prevDigit: string,
  targetDigit: string,
  phase: number | null
): void {
  const cardX = START_X + cardIndex * (CARD_W + CARD_GAP)
  const theme: CardTheme = cardIndex % 2 === 0 ? 'dark' : 'light'

  // Seed tile from background region (cardX, TILE_TOP, 72x128)
  for (let row = 0; row < TILE_H; row += 1) {
    const srcOffset = ((TILE_TOP + row) * WIDTH + cardX) * 4
    tile.set(bgRgba.subarray(srcOffset, srcOffset + CARD_W * 4), row * CARD_W * 4)
  }

  const targetSprite = cardSprites.get(getCardKey(theme, targetDigit))!
  if (phase === null || phase >= 1) {
    compositeRgbaPatch(tile, CARD_W, targetSprite, CARD_W, 0, TILE_CARD_OFFSET_Y, 0, 0, CARD_W, CARD_H)
  } else if (phase <= 0) {
    const prevSprite = cardSprites.get(getCardKey(theme, prevDigit))!
    compositeRgbaPatch(tile, CARD_W, prevSprite, CARD_W, 0, TILE_CARD_OFFSET_Y, 0, 0, CARD_W, CARD_H)
  } else {
    const prevSprite = cardSprites.get(getCardKey(theme, prevDigit))!
    const c = Math.abs(Math.cos(Math.PI * phase))
    const shade = 0.55 + 0.45 * c
    const scaledH = Math.max(1, Math.round(HALF_H * c))

    if (phase < 0.5) {
      compositeRgbaPatch(
        tile,
        CARD_W,
        targetSprite,
        CARD_W,
        0,
        TILE_CARD_OFFSET_Y,
        0,
        0,
        CARD_W,
        HALF_H
      )
      compositeRgbaPatch(
        tile,
        CARD_W,
        prevSprite,
        CARD_W,
        0,
        TILE_CARD_OFFSET_Y + HALF_H,
        0,
        HALF_H,
        CARD_W,
        HALF_H
      )
      compositeFlippingHalfIntoTile(
        tile,
        prevSprite,
        TILE_CARD_OFFSET_Y + (HALF_H - scaledH),
        0,
        scaledH,
        shade
      )
    } else {
      compositeRgbaPatch(
        tile,
        CARD_W,
        targetSprite,
        CARD_W,
        0,
        TILE_CARD_OFFSET_Y,
        0,
        0,
        CARD_W,
        HALF_H
      )
      compositeRgbaPatch(
        tile,
        CARD_W,
        prevSprite,
        CARD_W,
        0,
        TILE_CARD_OFFSET_Y + HALF_H,
        0,
        HALF_H,
        CARD_W,
        HALF_H
      )
      compositeFlippingHalfIntoTile(
        tile,
        targetSprite,
        TILE_CARD_OFFSET_Y + HALF_H,
        HALF_H,
        scaledH,
        shade
      )
    }

    drawTileHorizontalSeam(tile, TILE_CARD_OFFSET_Y + HALF_H)
  }

  // Composite metallic rings + punch holes covering top 46px of the 72x128 tile
  compositeRgbaPatch(tile, CARD_W, ringsOverlayRgba, WIDTH, 0, 0, cardX, TILE_TOP, CARD_W, 46)
}

function blitIndexedTile(dst: Uint8Array, tileIndexed: Uint8Array, cardIndex: number): void {
  const cardX = START_X + cardIndex * (CARD_W + CARD_GAP)
  for (let row = 0; row < TILE_H; row += 1) {
    const srcOffset = row * CARD_W
    dst.set(tileIndexed.subarray(srcOffset, srcOffset + CARD_W), (TILE_TOP + row) * WIDTH + cardX)
  }
}

function ensureAssetsInitialized(): CachedFlipAssets {
  if (cachedAssets) return cachedAssets

  const bgRgba = renderSvgToExactRgba(buildBackgroundSvg(), WIDTH, HEIGHT, false)
  const ringsOverlayRgba = renderSvgToExactRgba(buildRingsOverlaySvg(), WIDTH, HEIGHT, false)

  const sheetW = CARD_W * 10
  const sheetH = CARD_H * 2
  const sheetRgba = renderSvgToExactRgba(buildDigitSpriteSheetSvg(), sheetW, sheetH, true)

  const cardSprites = new Map<string, Uint8Array>()
  const themes: CardTheme[] = ['dark', 'light']
  themes.forEach((theme, rowIdx) => {
    for (let d = 0; d < 10; d += 1) {
      const sprite = extractPatch(sheetRgba, sheetW, d * CARD_W, rowIdx * CARD_H, CARD_W, CARD_H)
      cardSprites.set(getCardKey(theme, String(d)), sprite)
    }
  })

  // Build representative full frame containing flat + mid-flip tiles for 48-color quantization
  const sampleFull = new Uint8Array(WIDTH * HEIGHT * 4)
  sampleFull.set(bgRgba)
  const scratchTile = new Uint8Array(CARD_W * TILE_H * 4)
  const samplePhases: Array<[string, string, number | null]> = [
    ['2', '8', null],
    ['3', '9', 0.25],
    ['4', '8', 0.7],
    ['5', '9', null],
    ['6', '8', 0.45],
    ['7', '9', null],
  ]
  for (let i = 0; i < CARD_COUNT; i += 1) {
    const [p, t, ph] = samplePhases[i]
    renderCardTileRgba(scratchTile, bgRgba, ringsOverlayRgba, cardSprites, i, p, t, ph)
    const cardX = START_X + i * (CARD_W + CARD_GAP)
    for (let row = 0; row < TILE_H; row += 1) {
      const srcOffset = row * CARD_W * 4
      sampleFull.set(
        scratchTile.subarray(srcOffset, srcOffset + CARD_W * 4),
        ((TILE_TOP + row) * WIDTH + cardX) * 4
      )
    }
  }

  const sharedPalette = quantize(sampleFull, 48, { format: 'rgb565' })
  const bgIndexed = applyPalette(bgRgba, sharedPalette, 'rgb565')

  // Pre-index all 60 static settled card tiles (6 slots x 10 digits) once on startup
  const settledTileIndexed: Uint8Array[] = new Array(CARD_COUNT * 10)
  for (let slot = 0; slot < CARD_COUNT; slot += 1) {
    for (let d = 0; d < 10; d += 1) {
      const digit = String(d)
      renderCardTileRgba(scratchTile, bgRgba, ringsOverlayRgba, cardSprites, slot, digit, digit, null)
      settledTileIndexed[slot * 10 + d] = applyPalette(scratchTile, sharedPalette, 'rgb565')
    }
  }

  cachedAssets = {
    bgRgba,
    bgIndexed,
    ringsOverlayRgba,
    cardSprites,
    settledTileIndexed,
    sharedPalette,
  }
  return cachedAssets
}

const FLIP_PHASES = [0.22, 0.46, 0.72, 1.0] as const

function copyBgStripIntoSubFrame(
  subIndexed: Uint8Array,
  subW: number,
  bgIndexed: Uint8Array,
  leftX: number
): void {
  for (let row = 0; row < CARD_H; row += 1) {
    const bgOffset = (CARD_Y + row) * WIDTH + leftX
    subIndexed.set(bgIndexed.subarray(bgOffset, bgOffset + subW), row * subW)
  }
}

function blitCardBandIntoSubFrame(
  subIndexed: Uint8Array,
  subW: number,
  leftX: number,
  tileIndexed: Uint8Array,
  cardIndex: number
): void {
  const cardX = START_X + cardIndex * (CARD_W + CARD_GAP)
  const localX = cardX - leftX
  for (let row = 0; row < CARD_H; row += 1) {
    const tileOffset = (TILE_CARD_OFFSET_Y + row) * CARD_W
    subIndexed.set(tileIndexed.subarray(tileOffset, tileOffset + CARD_W), row * subW + localX)
  }
}

/**
 * Generates an animated 6-digit split-flap GIF for Tove Heritage OTP emails.
 * Frame 0 holds the final target OTP for Outlook Desktop compatibility, followed by
 * cropped dirty-rect flip frames settling cleanly once on the verified OTP.
 */
export function generateOtpFlipGif(code: string): Buffer {
  const cleanCode = code.trim()
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error('OTP code must be a 6-digit numeric string')
  }

  const assets = ensureAssetsInitialized()
  const targetDigits = cleanCode.split('').map(Number)
  const prevDigits = targetDigits.map((d, idx) => (d + 4 + idx) % 10)

  const indexBuf = new Uint8Array(WIDTH * HEIGHT)
  // Unpooled exact-size 72x128 tile buffer (byteOffset === 0 required by gifenc applyPalette)
  const flipTileRgba = new Uint8Array(CARD_W * TILE_H * 4)
  const gif = GIFEncoder({ initialCapacity: 16384, auto: true })

  // Frame 0: Full 520x300 settled target OTP (Outlook Desktop freezes on Frame 0)
  indexBuf.set(assets.bgIndexed)
  for (let i = 0; i < CARD_COUNT; i += 1) {
    blitIndexedTile(indexBuf, assets.settledTileIndexed[i * 10 + targetDigits[i]], i)
  }
  gif.writeFrame(indexBuf, WIDTH, HEIGHT, {
    palette: assets.sharedPalette,
    delay: 120,
    repeat: -1, // Play once (omit infinite Netscape 2.0 loop extension)
    dispose: 0,
  })

  // Pre-allocate max card-band buffer (472x106) and narrowest single-card / dual-card reusable buffers
  const fullBandW = CARD_COUNT * CARD_W + (CARD_COUNT - 1) * CARD_GAP // 472

  // Track which digit/phase was on screen in the previous frame so we only encode changed card bounds
  const displayedPhases = new Array<number | null>(CARD_COUNT).fill(null)

  for (let tick = 0; tick < TOTAL_ANIM_TICKS; tick += 1) {
    let minChangedCard = CARD_COUNT
    let maxChangedCard = -1
    const nextPhases = new Array<number | null>(CARD_COUNT)

    for (let i = 0; i < CARD_COUNT; i += 1) {
      const local = tick - i * CARD_STAGGER
      // Use negative sentinel -1 to denote prevDigit settled state before flip starts
      const nextPhase = local < 0 ? -1 : local >= FRAMES_PER_CARD - 1 ? null : FLIP_PHASES[local]
      nextPhases[i] = nextPhase

      const prevState = tick === 0 ? null : displayedPhases[i]
      if (tick === 0 || nextPhase !== prevState) {
        if (i < minChangedCard) minChangedCard = i
        if (i > maxChangedCard) maxChangedCard = i
      }
      displayedPhases[i] = nextPhase
    }

    if (maxChangedCard < minChangedCard) {
      continue
    }

    const leftX = tick === 0 ? START_X : START_X + minChangedCard * (CARD_W + CARD_GAP)
    const startCard = tick === 0 ? 0 : minChangedCard
    const endCard = tick === 0 ? CARD_COUNT - 1 : maxChangedCard
    const cardSpan = endCard - startCard + 1
    const subW = tick === 0 ? fullBandW : cardSpan * CARD_W + (cardSpan - 1) * CARD_GAP
    const subIndexed = new Uint8Array(subW * CARD_H)
    copyBgStripIntoSubFrame(subIndexed, subW, assets.bgIndexed, leftX)

    for (let i = startCard; i <= endCard; i += 1) {
      const phase = nextPhases[i]
      if (phase === -1) {
        blitCardBandIntoSubFrame(
          subIndexed,
          subW,
          leftX,
          assets.settledTileIndexed[i * 10 + prevDigits[i]],
          i
        )
      } else if (phase === null) {
        blitCardBandIntoSubFrame(
          subIndexed,
          subW,
          leftX,
          assets.settledTileIndexed[i * 10 + targetDigits[i]],
          i
        )
      } else {
        renderCardTileRgba(
          flipTileRgba,
          assets.bgRgba,
          assets.ringsOverlayRgba,
          assets.cardSprites,
          i,
          String(prevDigits[i]),
          String(targetDigits[i]),
          phase
        )
        const tileIndexed = applyPalette(flipTileRgba, assets.sharedPalette, 'rgb565')
        blitCardBandIntoSubFrame(subIndexed, subW, leftX, tileIndexed, i)
      }
    }

    const isLastFrame = tick === TOTAL_ANIM_TICKS - 1
    const beforePos = gif.stream.bytesView().length
    gif.writeFrame(subIndexed, subW, CARD_H, {
      delay: isLastFrame ? 1000 : 65,
      dispose: 0,
    })

    // Patch GIF89a Image Descriptor left/top position (x=leftX, y=CARD_Y) directly after 8B GCE
    const streamView = gif.stream.bytesView()
    const descIdx = beforePos + 8
    if (streamView[descIdx] === 0x2c) {
      streamView[descIdx + 1] = leftX & 0xff
      streamView[descIdx + 2] = (leftX >> 8) & 0xff
      streamView[descIdx + 3] = CARD_Y & 0xff
      streamView[descIdx + 4] = (CARD_Y >> 8) & 0xff
    }
  }

  gif.finish()
  return Buffer.from(gif.bytes())
}
