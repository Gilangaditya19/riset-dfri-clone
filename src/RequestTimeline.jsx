import React from 'react'
import { CheckCircle2, RotateCcw, Save, Send } from 'lucide-react'
import { formatTimelineTime, requestTimeline } from './request-timeline.mjs'

const icons = { draft: Save, submitted: Send, approved: CheckCircle2, rejected: RotateCcw }

// "Diajukan 23 Des 2026, 09.12 WIB · Disetujui 23 Des 2026, 14.05 WIB oleh Operator Satu"
export default function RequestTimeline({ request }) {
  const entries = requestTimeline(request)
  if (!entries.length) return null
  return <ul className="request-timeline" aria-label="Riwayat ajuan">
    {entries.map(entry => {
      const Icon = icons[entry.key]
      return <li key={entry.key} className={'request-timeline-' + entry.key}>
        <Icon size={13} aria-hidden="true" />
        <span>{entry.label}</span>
        <strong>{formatTimelineTime(entry.at) ?? 'waktu tidak tercatat'}</strong>
        {entry.by && <span>oleh <strong>{entry.by}</strong></span>}
      </li>
    })}
  </ul>
}
