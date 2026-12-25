import type { Request, Response } from 'express'
import { asyncHandler } from '../utils/asyncHandler'
import * as transactionService from '../services/transaction.service'
import { getPublicStellarConfig } from '../services/stellar.service'

export const getStellarConfig = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json({ success: true, data: getPublicStellarConfig() })
})

export const listTransactions = asyncHandler(async (req: Request, res: Response) => {
  const transactions = await transactionService.listTransactions(
    req.user!.sub,
    req.user!.role
  )
  res.status(200).json({ success: true, data: transactions })
})

export const initiateTransaction = asyncHandler(async (req: Request, res: Response) => {
  const transaction = await transactionService.initiateTransaction(
    req.user!.sub,
    req.body
  )
  res.status(201).json({ success: true, data: transaction })
})

export const verifyPayment = asyncHandler(async (req: Request, res: Response) => {
  const transaction = await transactionService.verifyIncomingPayment(
    req.user!.sub,
    req.user!.role,
    req.body
  )
  res.status(200).json({ success: true, data: transaction })
})

export const confirmEscrow = asyncHandler(async (req: Request, res: Response) => {
  const transaction = await transactionService.confirmEscrowFunds(
    req.user!.sub,
    req.params.id,
    req.body.stellarTxHash
  )
  res.status(200).json({ success: true, data: transaction })
})

export const syncOwnership = asyncHandler(async (req: Request, res: Response) => {
  const transaction = await transactionService.syncVerifiedTransactionOwnership(
    req.params.id,
    req.user!.sub
  )
  res.status(200).json({ success: true, data: transaction })
})

export const distributeFunds = asyncHandler(async (req: Request, res: Response) => {
  const transaction = await transactionService.distributeFundsAndIssueCertificate(
    req.params.id,
    req.user!.sub
  )
  res.status(200).json({ success: true, data: transaction })
})

export const retrySettlement = asyncHandler(async (req: Request, res: Response) => {
  const transaction = await transactionService.retrySettlement(
    req.params.id,
    req.user!.sub
  )
  res.status(200).json({ success: true, data: transaction })
})

export const retryCertificate = asyncHandler(async (req: Request, res: Response) => {
  const transaction = await transactionService.retryCertificateIssuance(
    req.params.id,
    req.user!.sub
  )
  res.status(200).json({ success: true, data: transaction })
})
