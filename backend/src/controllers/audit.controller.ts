import type { Request, Response } from 'express'
import { asyncHandler } from '../utils/asyncHandler'
import * as auditService from '../services/audit.service'

export const listLogs = asyncHandler(async (req: Request, res: Response) => {
  const logs = await auditService.listActivityLogs({
    entityType: req.query.entityType as string | undefined,
    action: req.query.action as string | undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
  })
  res.status(200).json({ success: true, data: logs })
})
