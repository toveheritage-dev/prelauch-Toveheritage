import { useMemo, useState } from 'react'
import { Activity, MessageSquare, Search, X } from 'lucide-react'
import type { ApiActivityLog, ApiAskLog } from '../../types/api'
import { formatShortDate } from '../../utils/media'

interface LogsAuditTabProps {
  activityLogs: ApiActivityLog[]
  askLogs: ApiAskLog[]
}

export default function LogsAuditTab({ activityLogs, askLogs }: LogsAuditTabProps) {
  const [logSubTab, setLogSubTab] = useState<'activity' | 'asks'>('activity')
  const [query, setQuery] = useState('')

  const normalizedQuery = query.trim().toLowerCase()

  const filteredActivity = useMemo(() => {
    if (!normalizedQuery) return activityLogs
    return activityLogs.filter(
      (log) =>
        log.action.toLowerCase().includes(normalizedQuery) ||
        log.entityType.toLowerCase().includes(normalizedQuery) ||
        log.summary.toLowerCase().includes(normalizedQuery) ||
        (log.actor?.email || '').toLowerCase().includes(normalizedQuery)
    )
  }, [activityLogs, normalizedQuery])

  const filteredAsks = useMemo(() => {
    if (!normalizedQuery) return askLogs
    return askLogs.filter(
      (ask) =>
        ask.artwork.title.toLowerCase().includes(normalizedQuery) ||
        ask.artwork.artist.name.toLowerCase().includes(normalizedQuery) ||
        ask.requester.fullName.toLowerCase().includes(normalizedQuery) ||
        ask.contactChannel.toLowerCase().includes(normalizedQuery)
    )
  }, [askLogs, normalizedQuery])

  return (
    <div className="space-y-6">
      <div className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setLogSubTab('activity')}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs border transition-colors cursor-pointer ${
              logSubTab === 'activity'
                ? 'bg-white text-black border-white font-medium'
                : 'border-[#1F1F1F] bg-black text-[#888888] hover:text-white'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Platform Audit Trail ({activityLogs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setLogSubTab('asks')}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs border transition-colors cursor-pointer ${
              logSubTab === 'asks'
                ? 'bg-white text-black border-white font-medium'
                : 'border-[#1F1F1F] bg-black text-[#888888] hover:text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>ASK Inquiry Logs ({askLogs.length})</span>
          </button>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-3.5 h-3.5 text-[#737373] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter logs..."
            aria-label="Filter logs"
            className="w-full bg-black border border-[#1F1F1F] rounded-lg pl-9 pr-8 py-2 text-xs text-white placeholder:text-[#666666] focus:outline-none focus:border-white"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear log filter"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#737373] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {logSubTab === 'activity' ? (
        <div className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl divide-y divide-[#181818]">
          {filteredActivity.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#737373]">
              No activity log entries match your filter.
            </p>
          ) : (
            filteredActivity.map((log) => (
              <div
                key={log.id}
                className="p-6 flex flex-wrap items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full border border-[#262626] bg-black font-mono text-[10px] text-white">
                      {log.action}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-[#737373]">
                      {log.entityType}
                    </span>
                  </div>
                  <p className="text-[#E5E5E5]">{log.summary}</p>
                </div>
                <div className="text-right text-[11px] font-mono text-[#737373] tabular-nums shrink-0">
                  <span className="block">{log.actor?.email || log.actorRole || 'SYSTEM'}</span>
                  <span>{formatShortDate(log.createdAt)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl divide-y divide-[#181818]">
          {filteredAsks.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#737373]">
              No ASK inquiry records match your filter.
            </p>
          ) : (
            filteredAsks.map((ask) => (
              <div
                key={ask.id}
                className="p-6 flex flex-wrap items-start justify-between gap-4 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <span className="text-[10px] font-mono uppercase text-[#10B981]">
                    {ask.contactChannel} · {ask.ownerType}
                  </span>
                  <p className="text-white font-medium">
                    {ask.artwork.title} ({ask.artwork.artist.name})
                  </p>
                  <p className="text-[#CCCCCC]">{ask.prefilledMessage}</p>
                </div>
                <div className="text-right text-[11px] font-mono text-[#737373] tabular-nums shrink-0">
                  <span className="block text-white">By {ask.requester.fullName}</span>
                  <span className="block">
                    Target: {ask.ownerCollector?.fullName || ask.ownerArtist?.name || 'Studio'}
                  </span>
                  <span>{formatShortDate(ask.createdAt)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
