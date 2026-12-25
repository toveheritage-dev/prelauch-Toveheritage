import type { Prisma } from '@prisma/client'
import { prisma } from '../utils/prisma'

export interface LogActivityInput {
  actorId?: string | null
  actorRole?: string | null
  actorName?: string | null
  action: string
  entityType: string
  entityId?: string | null
  summary: string
  metadata?: Record<string, unknown> | null
}

/**
 * Persists an audit trail entry in ActivityLog without crashing primary mutations if telemetry experiences transient load.
 */
export async function logActivity(
  input: LogActivityInput,
  dbClient?: Prisma.TransactionClient
): Promise<void> {
  const client = dbClient ?? prisma
  try {
    await client.activityLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorRole: input.actorRole ?? null,
        actorName: input.actorName ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        summary: input.summary,
        metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    })
  } catch (err) {
    console.warn('ActivityLog telemetry write warning:', err)
  }
}

/**
 * Fire-and-forget ActivityLog persistence for latency-critical transaction/checkout paths.
 */
export function logActivityAsync(input: LogActivityInput): void {
  void logActivity(input).catch((err) => {
    console.warn('Non-blocking ActivityLog error:', err)
  })
}

export async function listActivityLogs(filters?: {
  entityType?: string
  action?: string
  limit?: number
}) {
  return prisma.activityLog.findMany({
    where: {
      ...(filters?.entityType ? { entityType: filters.entityType } : {}),
      ...(filters?.action ? { action: filters.action } : {}),
    },
    include: {
      actor: {
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(filters?.limit ?? 100, 1), 250),
  })
}
