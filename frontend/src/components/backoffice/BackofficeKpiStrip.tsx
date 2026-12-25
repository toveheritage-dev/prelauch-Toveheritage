interface BackofficeKpiStripProps {
  pendingSettlementCount: number
  settledOrdersCount: number
  publishedArtworksCount: number
  collectorsCount: number
}

export default function BackofficeKpiStrip({
  pendingSettlementCount,
  settledOrdersCount,
  publishedArtworksCount,
  collectorsCount,
}: BackofficeKpiStripProps) {
  const items: Array<{ label: string; value: number }> = [
    { label: 'Pending Settlement', value: pendingSettlementCount },
    { label: 'Settled Orders', value: settledOrdersCount },
    { label: 'Published Artworks', value: publishedArtworksCount },
    { label: 'Collectors', value: collectorsCount },
  ]

  return (
    <section
      aria-label="Backoffice KPI summary"
      className="grid grid-cols-2 lg:grid-cols-4 gap-3"
    >
      {items.map((item) => (
        <div
          key={item.label}
          className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl px-4 sm:px-5 py-4 flex items-baseline justify-between gap-2 sm:gap-3"
        >
          <span className="text-[10px] uppercase tracking-[0.14em] sm:tracking-[0.16em] text-[#737373]">
            {item.label}
          </span>
          <span className="text-xl sm:text-2xl font-light text-white font-mono tabular-nums shrink-0">
            {item.value}
          </span>
        </div>
      ))}
    </section>
  )
}
