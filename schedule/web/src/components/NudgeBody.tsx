import { AlertTriangle } from 'lucide-react'
import { nudgeText } from '../lib/nudge'
import { useWorld } from '../state/AppContext'
import { useLiveFeed } from '../state/LiveFeed'
import { Button } from './ui'

/** Where to go after the main action, as useGo(screen, query) takes it. */
export interface NudgeTarget { screen: string; query?: string }

/** The top Live ops alert for attendees (the mocked one while Live ops is offline). */
export default function NudgeBody({ onDone }: { onDone: (to?: NudgeTarget) => void }) {
  const W = useWorld()
  const { nudge, dismiss } = useLiveFeed()
  if (!nudge) {
    return (
      <div>
        <h3 className="font-head m-0 mb-2" style={{ fontSize: 22 }}>Nicio alertă acum</h3>
        <p className="m-0 mb-5" style={{ color: 'var(--text-2)' }}>Îți spunem aici când un bar, o toaletă sau o intrare din apropiere se aglomerează.</p>
        <Button onClick={() => onDone()}>Închide</Button>
      </div>
    )
  }
  const t = nudgeText(nudge, W)
  const act = () => {
    dismiss(nudge.key)
    onDone(nudge.live ? { screen: 'map', query: `focus=${encodeURIComponent(nudge.redirect_poi_id)}` } : { screen: 'favorite', query: 'tab=mine' })
  }
  return (
    <div>
      <h3 className="font-head m-0 mb-2 flex items-center gap-2" style={{ fontSize: 22 }}><AlertTriangle size={20} color="var(--accent-text)" />{t.title}</h3>
      <p className="m-0 mb-5" style={{ color: 'var(--text-2)' }}>{t.long}</p>
      <Button onClick={act}>{nudge.live ? 'Arată pe hartă' : 'Mută pauza'}</Button>
      <button onClick={() => onDone()} className="w-full mt-3 py-2 text-[15px]" style={{ color: 'var(--text-2)' }}>Mai târziu</button>
    </div>
  )
}
