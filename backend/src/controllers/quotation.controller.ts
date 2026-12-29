import type { Request, Response } from 'express'
import type { QuotationStatus } from '@prisma/client'
import { asyncHandler } from '../utils/asyncHandler'
import * as quotationService from '../services/quotation.service'

export const listQuotations = asyncHandler(async (req: Request, res: Response) => {
  const statusFilter = req.query.status as QuotationStatus | undefined
  const quotations = await quotationService.listQuotations(
    req.user!.sub,
    req.user!.role,
    statusFilter
  )
  res.status(200).json({ success: true, data: quotations })
})

export const getQuotationByCode = asyncHandler(async (req: Request, res: Response) => {
  const quotation = await quotationService.getQuotationByCode(
    req.params.code,
    req.user!.sub,
    req.user!.role
  )
  res.status(200).json({ success: true, data: quotation })
})

export const previewBreakdown = asyncHandler(async (req: Request, res: Response) => {
  const breakdown = await quotationService.previewQuotationBreakdown({
    actorId: req.user!.sub,
    actorRole: req.user!.role,
    artworkId: req.body.artworkId,
    agreedPrice: req.body.agreedPrice,
    shippingFee: req.body.shippingFee,
    shippingFeeRecipient: req.body.shippingFeeRecipient,
    currency: req.body.currency,
    isGalleryCollab: req.body.isGalleryCollab,
    sellerSplitPct: req.body.sellerSplitPct,
    gallerySplitPct: req.body.gallerySplitPct,
    settlementMode: req.body.settlementMode,
  })
  res.status(200).json({ success: true, data: breakdown })
})

export const createUnifiedQuotation = asyncHandler(async (req: Request, res: Response) => {
  const quotation = await quotationService.createUnifiedQuotation(
    req.user!.sub,
    req.user!.role,
    req.body
  )
  res.status(201).json({ success: true, data: quotation })
})

export const createCollectorQuotation = asyncHandler(async (req: Request, res: Response) => {
  const quotation = await quotationService.createCollectorQuotation(
    req.user!.sub,
    req.body
  )
  res.status(201).json({ success: true, data: quotation })
})

export const createBackofficeQuotation = asyncHandler(async (req: Request, res: Response) => {
  const quotation = await quotationService.createBackofficeQuotation(
    req.user!.sub,
    req.body
  )
  res.status(201).json({ success: true, data: quotation })
})

export const manageQuotation = asyncHandler(async (req: Request, res: Response) => {
  const quotation = await quotationService.manageQuotation(
    req.params.id,
    req.user!.sub,
    req.user!.role,
    req.body
  )
  res.status(200).json({ success: true, data: quotation })
})

export const deleteDraftQuotation = asyncHandler(async (req: Request, res: Response) => {
  const result = await quotationService.deleteDraftQuotation(
    req.params.id,
    req.user!.sub,
    req.user!.role
  )
  res.status(200).json({ success: true, data: result })
})

export const respondQuotation = asyncHandler(async (req: Request, res: Response) => {
  const quotation = await quotationService.buyerRespondQuotation(
    req.params.id,
    req.user!.sub,
    req.body
  )
  res.status(200).json({ success: true, data: quotation })
})
