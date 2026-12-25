import type { NextFunction, Request, Response } from 'express'
import { Prisma } from '@prisma/client'
import { ZodError } from 'zod'
import { env } from '../config/env'
import { AppError } from '../utils/AppError'

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND'))
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  const isProd = env.NODE_ENV === 'production'

  if (err instanceof AppError) {
    const safeMessage =
      isProd && err.statusCode >= 500
        ? 'An internal service error occurred'
        : err.message
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: safeMessage,
        ...(err.details !== undefined && (!isProd || err.statusCode < 500)
          ? { details: err.details }
          : {}),
      },
    })
    return
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Input validation failed',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    })
    return
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({
        success: false,
        error: {
          code: 'DUPLICATE_ENTRY',
          message: 'A record with the provided unique field already exists',
          ...(!isProd && err.meta ? { details: err.meta } : {}),
        },
      })
      return
    }

    if (err.code === 'P2025') {
      res.status(404).json({
        success: false,
        error: {
          code: 'RECORD_NOT_FOUND',
          message: 'Requested record was not found',
        },
      })
      return
    }

    if (err.code === 'P2003') {
      res.status(400).json({
        success: false,
        error: {
          code: 'FOREIGN_KEY_CONSTRAINT',
          message: 'Referenced record does not exist or cannot be removed while referenced',
        },
      })
      return
    }
  }

  const message =
    err instanceof Error ? err.message : 'An unexpected internal error occurred'

  if (env.NODE_ENV !== 'test') {
    console.error(
      '[Unhandled Error]',
      isProd ? message : err
    )
  }

  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: isProd ? 'Internal server error' : message,
    },
  })
}
