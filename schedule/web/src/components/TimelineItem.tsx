import type { ReactNode } from 'react'

/** Time label on the left, content on the right. */
export default function TimelineItem({ time, end, children, dot = 'var(--accent)' }: { time: string; end?: string; children: ReactNode; dot?: string }) {
  return (
    <div className="flex gap-3">
      <div className="shrink-0 pt-4 text-right" style={{ width: 44 }}>
        <div className="text-[14px] font-semibold">{time}</div>
        {end && <div className="text-[12px]" style={{ color: 'var(--text-2)' }}>{end}</div>}
      </div>
      <div className="relative flex-1 min-w-0">{children}
        <span className="absolute" style={{ left: -15, top: 22, width: 8, height: 8, borderRadius: 8, background: dot }} />
      </div>
    </div>
  )
}
