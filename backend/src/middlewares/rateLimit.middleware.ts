import { rateLimit } from 'express-rate-limit'
import { env } from '../config/env'

function buildRateLimitResponse(message: string) {
  return {
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message,
    },
  }
}

export const globalApiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'production' ? 300 : 1000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: (req) => req.path === '/health',
  message: buildRateLimitResponse(
    'Too many requests from this IP. Please try again in a few minutes.'
  ),
})

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'production' ? 20 : 200,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: buildRateLimitResponse(
    'Too many authentication attempts. Please wait 15 minutes before retrying.'
  ),
})

export const quotationRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'production' ? 60 : 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: buildRateLimitResponse(
    'Too many quotation requests from this IP. Please slow down.'
  ),
})

export const transactionRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'production' ? 40 : 250,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: (req) => req.method === 'GET' && req.path === '/stellar-config',
  message: buildRateLimitResponse(
    'Transaction rate limit exceeded. Please wait before submitting another Stellar operation.'
  ),
})
