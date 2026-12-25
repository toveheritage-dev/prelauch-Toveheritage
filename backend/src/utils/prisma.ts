import { PrismaClient } from '@prisma/client'
import { env } from '../config/env'

function buildPooledDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', '15')
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '30')
    }
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', '20')
    }
    return parsed.toString()
  } catch {
    return rawUrl
  }
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: buildPooledDatabaseUrl(env.DATABASE_URL),
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    transactionOptions: {
      maxWait: 15_000,
      timeout: 25_000,
    },
  })

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma
}
