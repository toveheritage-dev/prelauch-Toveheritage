import { MailtrapClient } from 'mailtrap'
import type { OtpPurpose } from '@prisma/client'
import { env } from '../config/env'
import { AppError } from '../utils/AppError'
import { generateOtpFlipGif } from './otpFlipGifService'

const DEFAULT_SENDER_EMAIL = 'no-reply@toveheritage.org'
const DEFAULT_SENDER_NAME = 'Tove Heritage'
const DEFAULT_OTP_EXPIRY_MINUTES = 10

const PLACEHOLDER_TOKENS = new Set([
  'your_mailtrap_transactional_api_token',
  'PASTE_YOUR_MAILTRAP_API_TOKEN_HERE',
])

let cachedClient: MailtrapClient | null = null
let cachedToken = ''

function isPlaceholderToken(value?: string): boolean {
  if (!value) return true
  const trimmed = value.trim()
  if (!trimmed || PLACEHOLDER_TOKENS.has(trimmed)) return true
  return /^<[^>]+>$/.test(trimmed)
}

function getMailtrapConfig() {
  const token = (process.env.MAILTRAP_API_TOKEN || '').trim()
  const senderEmail =
    (process.env.MAILTRAP_SENDER_EMAIL || '').trim() || DEFAULT_SENDER_EMAIL
  const senderName =
    (process.env.MAILTRAP_SENDER_NAME || '').trim() || DEFAULT_SENDER_NAME

  return { token, senderEmail, senderName }
}

function getMailtrapClient(token: string): MailtrapClient {
  if (!cachedClient || cachedToken !== token) {
    // Strictly Transactional Stream (send.api.mailtrap.io), never sandbox or bulk.
    cachedClient = new MailtrapClient({ token })
    cachedToken = token
  }
  return cachedClient
}

function extractSafeMailtrapError(err: unknown): string {
  if (err && typeof err === 'object') {
    const maybeAxios = err as {
      message?: unknown
      response?: { status?: unknown; data?: { errors?: unknown; message?: unknown } }
    }
    const status = maybeAxios.response?.status
    const errors = maybeAxios.response?.data?.errors
    const apiMsg = maybeAxios.response?.data?.message
    const details = Array.isArray(errors)
      ? errors.join('; ')
      : typeof apiMsg === 'string'
        ? apiMsg
        : typeof maybeAxios.message === 'string'
          ? maybeAxios.message
          : 'Unknown Mailtrap error'
    return status ? `HTTP ${String(status)}: ${details}` : details
  }
  return err instanceof Error ? err.message : 'Unknown Mailtrap error'
}

function buildHtmlSplitFlapFallback(code: string): string {
  const digits = code.split('')
  const cells = digits
    .map((digit, index) => {
      const isDark = index % 2 === 0
      const bg = isDark ? '#0D0F10' : '#F2F2EE'
      const fg = isDark ? '#F2F2EE' : '#0D0F10'
      return `<td style="padding:0 4px;">
        <div style="width:64px;height:94px;line-height:94px;border-radius:8px;background-color:${bg};color:${fg};font-size:44px;font-weight:700;text-align:center;font-family:'Montserrat',Arial,Helvetica,sans-serif;border:1px solid #262629;">
          ${digit}
        </div>
      </td>`
    })
    .join('')

  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;max-width:520px;background-color:#1B4F85;border-radius:10px;border:1px solid #22262b;">
    <tr>
      <td align="center" style="padding:36px 12px;">
        <table role="presentation" cellspacing="0" cellpadding="0" align="center">
          <tr>${cells}</tr>
        </table>
      </td>
    </tr>
  </table>`
}

function buildOtpEmailContent(params: {
  code: string
  purpose: OtpPurpose
  username?: string | null
  expiryMinutes: number
  hasInlineGif: boolean
}) {
  const isRegistration = params.purpose === 'REGISTER'
  const subject = isRegistration
    ? 'Verify your Tove Heritage account'
    : 'Verify your new email address'

  const greetingLine = params.username ? `@${params.username},` : 'Collector,'

  const text = [
    'TOVE HERITAGE PRESENTS',
    '',
    greetingLine,
    'Your verification code is:',
    '',
    params.code,
    '',
    `This code is valid for ${params.expiryMinutes} minutes. For your security, do not share this code with anyone, including Tove Heritage representatives.`,
    '',
    'Thank you for being part of Tove Heritage.',
  ].join('\n')

  const scoreboardVisual = params.hasInlineGif
    ? `<img src="cid:otp" width="520" alt="Verification code: ${params.code}" style="display:block;width:100%;max-width:520px;height:auto;border:0;border-radius:10px;">`
    : buildHtmlSplitFlapFallback(params.code)

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${subject}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#000000;color:#ffffff;font-family:'Montserrat',Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;background-color:#000000;">
      <tr>
        <td align="center" style="padding:40px 16px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;max-width:520px;margin:0 auto;">
            <tr>
              <td style="font-family:'Montserrat',Arial,Helvetica,sans-serif;font-size:20px;font-weight:600;color:#ffffff;padding-bottom:20px;letter-spacing:-0.01em;">
                Your verification code is:
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:0;">
                ${scoreboardVisual}
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:20px 0 24px 0;">
                <p style="margin:0 0 8px 0;font-family:'Montserrat',Arial,Helvetica,sans-serif;font-size:11px;font-weight:500;letter-spacing:0.14em;text-transform:uppercase;color:#8A8A8E;">
                  TAP OR SELECT CODE TO COPY
                </p>
                <div style="display:inline-block;padding:12px 24px;border:1px solid #262629;background-color:#0F0F10;border-radius:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,'Montserrat',monospace;font-size:20px;font-weight:700;letter-spacing:6px;color:#ffffff;">
                  ${params.code}
                </div>
              </td>
            </tr>
            <tr>
              <td style="font-family:'Montserrat',Arial,Helvetica,sans-serif;font-size:14px;line-height:23px;color:#d4d4d8;">
                This code is valid for ${params.expiryMinutes} minutes. For your security, do not share this code with anyone, including Tove Heritage representatives.
              </td>
            </tr>
            <tr>
              <td style="font-family:'Montserrat',Arial,Helvetica,sans-serif;font-size:14px;line-height:23px;color:#d4d4d8;padding-top:20px;">
                Thank you for being part of Tove Heritage.
              </td>
            </tr>
            <tr>
              <td style="font-family:'Montserrat',Arial,Helvetica,sans-serif;font-size:13px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:#ffffff;padding-top:32px;">
                TOVE HERITAGE PRESENTS
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`

  return { subject, text, html }
}

/**
 * Delivers a 6-digit OTP email with an inline split-flap GIF via Mailtrap Transactional API
 * (`send.api.mailtrap.io`), falling back safely to pure HTML/CSS split-flap cards if GIF generation fails.
 */
export async function sendOtpEmail(params: {
  toEmail: string
  code: string
  purpose: OtpPurpose
  username?: string | null
  expiryMinutes?: number
}): Promise<void> {
  const { token, senderEmail, senderName } = getMailtrapConfig()

  if (isPlaceholderToken(token)) {
    if (env.NODE_ENV !== 'production') {
      console.info(
        `[MAIL DEV FALLBACK] Purpose: ${params.purpose} | To: ${params.toEmail} | Code: ${params.code}`
      )
      return
    }
    throw new AppError(
      'Email delivery service is not configured on the server (missing Mailtrap API token).',
      503,
      'MAIL_NOT_CONFIGURED'
    )
  }

  let gifBuffer: Buffer | null = null
  try {
    gifBuffer = generateOtpFlipGif(params.code)
  } catch (gifErr) {
    console.error(
      `[mailService] OTP flip GIF generation failed, falling back to HTML cards: ${extractSafeMailtrapError(gifErr)}`
    )
  }

  const expiryMinutes = params.expiryMinutes ?? DEFAULT_OTP_EXPIRY_MINUTES
  const { subject, text, html } = buildOtpEmailContent({
    code: params.code,
    purpose: params.purpose,
    username: params.username,
    expiryMinutes,
    hasInlineGif: Boolean(gifBuffer),
  })

  try {
    const client = getMailtrapClient(token)
    await client.send({
      from: {
        email: senderEmail,
        name: senderName,
      },
      to: [{ email: params.toEmail }],
      subject,
      text,
      html,
      category: 'Tove Heritage OTP',
      ...(gifBuffer
        ? {
            attachments: [
              {
                filename: 'otp-code.gif',
                content: gifBuffer,
                type: 'image/gif',
                disposition: 'inline',
                content_id: 'otp',
              },
            ],
          }
        : {}),
    })
  } catch (err) {
    if (env.NODE_ENV === 'test') {
      console.info(
        `[MAIL DEV FALLBACK] Purpose: ${params.purpose} | To: ${params.toEmail} | Code: ${params.code}`
      )
      return
    }
    const safeMessage = token
      ? extractSafeMailtrapError(err).split(token).join('[REDACTED]')
      : extractSafeMailtrapError(err)
    console.error(`[mailService] Mailtrap delivery failed: ${safeMessage}`)
    throw new AppError(
      'Unable to send verification email right now. Check Mailtrap configuration and try again.',
      502,
      'MAIL_DELIVERY_FAILED'
    )
  }
}
