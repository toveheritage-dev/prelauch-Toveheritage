import { Cpu } from 'lucide-react'
import type { NormalizedBreakdownDisplay } from '../utils/quotationBreakdown'
import { formatUsdc } from '../utils/media'

interface QuotationBreakdownTableProps {
  breakdown: NormalizedBreakdownDisplay
  liveGasOverrideXlm?: number | null
  compact?: boolean
}

export default function QuotationBreakdownTable({
  breakdown,
  liveGasOverrideXlm,
  compact = false,
}: QuotationBreakdownTableProps) {
  const effectiveGas =
    liveGasOverrideXlm !== undefined && liveGasOverrideXlm !== null && liveGasOverrideXlm > 0
      ? liveGasOverrideXlm
      : breakdown.gasFeeEstimate
  const totalWithGas = Number((breakdown.totalPayment + effectiveGas).toFixed(4))

  return (
    <div
      className={`border border-[#222222] bg-[#080808] ${
        compact ? 'p-3.5 text-[11px]' : 'p-4 sm:p-5 text-xs'
      } space-y-3`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#181818]">
        <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-[#A3A3A3]">
          <Cpu className="w-3 h-3 text-emerald-400" />
          <span>Soroban Smart Contract Breakdown</span>
        </span>
        <span className="text-[10px] font-mono text-[#737373] uppercase">
          {breakdown.isPrimarySale ? 'Primary Sale' : 'Secondary Resale'}
        </span>
      </div>

      <dl className="space-y-2 font-mono">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-[#CCCCCC] font-sans">1. Artwork Price</dt>
          <dd className="text-white">
            {formatUsdc(breakdown.agreedPrice)} {breakdown.currency}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-3">
          <dt className="text-[#A3A3A3] font-sans">
            2. Shipment Fee{' '}
            <span className="text-[10px] font-mono text-[#737373]">
              (
              {breakdown.shippingFee > 0
                ? breakdown.shippingFeeRecipient === 'PLATFORM'
                  ? 'Handled by Tove Heritage'
                  : 'Allocated to Seller'
                : 'No Shipment Fee'}
              )
            </span>
          </dt>
          <dd className="text-[#E5E5E5]">
            {formatUsdc(breakdown.shippingFee)} {breakdown.currency}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-3">
          <dt className="text-[#A3A3A3] font-sans">
            3. Artist Royalty{' '}
            <span className="text-[10px] font-mono text-[#737373]">
              (Auto · {breakdown.artistRoyaltyPercent.toFixed(2)}%)
            </span>
          </dt>
          <dd className="text-[#E5E5E5]">
            {formatUsdc(breakdown.artistRoyaltyAmount)} {breakdown.currency}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-3">
          <dt className="text-[#A3A3A3] font-sans">
            4. Collector Royalty{' '}
            <span className="text-[10px] font-mono text-[#737373]">
              (Auto · {breakdown.collectorRoyaltyPercent.toFixed(2)}%
              {breakdown.isPrimarySale ? ' · Primary' : ''})
            </span>
          </dt>
          <dd className="text-[#E5E5E5]">
            {formatUsdc(breakdown.collectorRoyaltyAmount)} {breakdown.currency}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-3">
          <dt className="text-[#A3A3A3] font-sans">
            5. Platform Fee{' '}
            <span className="text-[10px] font-mono text-[#737373]">
              (Auto · {breakdown.platformFeePercent.toFixed(2)}%)
            </span>
          </dt>
          <dd className="text-[#E5E5E5]">
            {formatUsdc(breakdown.platformFeeAmount)} {breakdown.currency}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-3">
          <dt className="text-[#A3A3A3] font-sans">
            6. Gas Fee{' '}
            <span className="text-[10px] font-mono text-[#737373]">
              (Live Stellar Network)
            </span>
          </dt>
          <dd className="text-[#9E9E9E]">~{effectiveGas.toFixed(5)} XLM</dd>
        </div>
      </dl>

      <div className="pt-3 border-t border-[#262626] flex items-baseline justify-between gap-3">
        <div>
          <span className="text-[10px] uppercase tracking-[0.18em] text-white font-medium block">
            TOTAL PAYMENT
          </span>
          <span className="text-[10px] text-[#737373]">
            On-chain split {formatUsdc(breakdown.totalPayment)} {breakdown.currency} + live
            Stellar network gas
          </span>
        </div>
        <div className="text-right font-mono">
          <span className="text-base sm:text-lg font-medium text-emerald-300">
            {breakdown.currency === 'XLM'
              ? totalWithGas.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 4,
                })
              : formatUsdc(breakdown.totalPayment)}{' '}
            {breakdown.currency}
          </span>
          {breakdown.currency === 'USDC' && (
            <span className="block text-[10px] text-[#737373] mt-0.5">
              + ~{effectiveGas.toFixed(5)} XLM network gas
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
