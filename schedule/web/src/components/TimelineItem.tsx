import type { ReactNode } from 'react'

/** Time label on the left, content on the right.
 *  `past`: a set that is over. Its content is plain text, not a card, so the time sits level with the
 *  first line, and the time and the dot read as secondary. */
export default function TimelineItem({ time, end, children, dot = 'var(--accent)', past }: { time: string; end?: string; children: ReactNode; dot?: string; past?: boolean }) {
  const top = past ? 0 : 16
  return (
    <div className="flex gap-3">
      <div className="shrink-0 text-right tabular-nums" style={{ width: 44, paddingTop: top }}>
        <div className="text-[14px] font-semibold" style={past ? { color: 'var(--text-2)' } : undefined}>{time}</div>
        {end && <div className="text-[12px]" style={{ color: 'var(--text-2)' }}>{end}</div>}
      </div>
      {/* past text starts where the text inside a card does (1 px border, 16 px padding) */}
      <div className="relative flex-1 min-w-0" style={past ? { paddingLeft: 17 } : undefined}>{children}
        {/* centred in the 12 px gap, clear of the last digit of the time */}
        <span className="absolute" style={{ left: -10, top: top + 6, width: 8, height: 8, borderRadius: 8, background: past ? 'var(--text-2)' : dot }} />
      </div>
    </div>
  )
}
