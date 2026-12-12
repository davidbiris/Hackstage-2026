import { Footprints } from 'lucide-react'

export const Walk = ({ minutes, meters }: { minutes: number; meters: number }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Footprints size={14} strokeWidth={1.75} className="shrink-0" />{minutes} min, {meters} m</span>
)

export default function WalkSegment({ minutes, meters, to }: { minutes: number; meters: number; to: string }) {
  return (
    <div className="flex items-center gap-2 py-2 pl-[3px] text-[14px]" style={{ color: 'var(--text-2)' }}>
      <span style={{ width: 2, alignSelf: 'stretch', background: 'repeating-linear-gradient(var(--border) 0 4px, transparent 4px 8px)' }} />
      <span className="min-w-0"><Walk minutes={minutes} meters={meters} /> până la {to}</span>
    </div>
  )
}
