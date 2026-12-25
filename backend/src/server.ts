import { createApp } from './app'
import { env } from './config/env'
import { createHorizonServer, resolvePriorityFeeStroops } from './services/stellar.service'
import { prisma } from './utils/prisma'

const app = createApp()
const host = env.NODE_ENV === 'production' ? '127.0.0.1' : undefined

const server = app.listen(env.PORT, host ?? '0.0.0.0', () => {
  const displayHost = host ?? 'localhost'
  console.log(
    `[Tove Heritage Backend] Listening on http://${displayHost}:${env.PORT} (${env.NODE_ENV}, Stellar=${env.STELLAR_NETWORK})`
  )

  // Pre-warm Supabase connection pool & Horizon TLS/fee cache in background so initial requests are fast
  void prisma
    .$connect()
    .then(() => {
      console.log('[Tove Heritage Backend] Supabase Prisma pool pre-warmed.')
    })
    .catch((err) => {
      console.warn(
        '[Tove Heritage Backend] Initial Prisma warm-up deferred:',
        err instanceof Error ? err.message : err
      )
    })

  void resolvePriorityFeeStroops(createHorizonServer()).catch(() => {})
})

let shuttingDown = false

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[Tove Heritage Backend] Received ${signal}, draining connections...`)

  const forceExitTimer = setTimeout(() => {
    console.error('[Tove Heritage Backend] Graceful shutdown timed out; forcing exit.')
    process.exit(1)
  }, 10_000)
  forceExitTimer.unref()

  try {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          reject(err)
          return
        }
        resolve()
      })
    })
    await prisma.$disconnect()
    console.log('[Tove Heritage Backend] HTTP server and Prisma pool closed cleanly.')
    clearTimeout(forceExitTimer)
    process.exit(0)
  } catch (err) {
    console.error('[Tove Heritage Backend] Error during shutdown:', err)
    clearTimeout(forceExitTimer)
    process.exit(1)
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('unhandledRejection', (reason) => {
  console.error('[Tove Heritage Backend] Unhandled Promise Rejection:', reason)
})
process.on('uncaughtException', (err) => {
  console.error('[Tove Heritage Backend] Uncaught Exception:', err)
  void shutdown('uncaughtException')
})
