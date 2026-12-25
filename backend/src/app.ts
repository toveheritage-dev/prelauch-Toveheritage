import fs from 'node:fs'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import { env, getAllowedCorsOrigins } from './config/env'
import apiRouter from './routes'
import { errorHandler, notFoundHandler } from './middlewares/error.middleware'
import { globalApiRateLimiter } from './middlewares/rateLimit.middleware'
import { getLocalUploadsRoot } from './services/upload.service'
import { AppError } from './utils/AppError'

export function createApp() {
  const app = express()

  // Trust Nginx reverse proxy (X-Forwarded-For) so rate limiters read real client IP
  app.set('trust proxy', 1)

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })
  )

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true)
          return
        }
        const allowed = getAllowedCorsOrigins()
        const normalizedOrigin = origin.trim().replace(/\/+$/, '')
        if (allowed.includes(normalizedOrigin)) {
          callback(null, true)
          return
        }
        callback(new AppError(`Origin ${origin} is not allowed by CORS policy`, 403, 'CORS_NOT_ALLOWED'))
      },
      credentials: true,
    })
  )

  app.use(express.json({ limit: '15mb' }))
  app.use(express.urlencoded({ extended: true, limit: '15mb' }))

  if (env.NODE_ENV !== 'test') {
    app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'))
  }

  const uploadsRoot = getLocalUploadsRoot()
  fs.mkdirSync(uploadsRoot, { recursive: true })
  app.use('/uploads', express.static(uploadsRoot, { maxAge: '7d' }))

  app.use('/api', globalApiRateLimiter, apiRouter)

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
