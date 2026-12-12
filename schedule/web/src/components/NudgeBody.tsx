import { AlertTriangle } from 'lucide-react'
import { nudgeText } from '../lib/nudge'
import { useWorld } from '../state/AppContext'
import { useLiveFeed } from '../state/LiveFeed'
import { Button } from './ui'

/** The top Live ops alert for attendees. `onDone` closes it. */
export default function NudgeBody({ onDone }: { onDone: () => void }) {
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
  // Reading it counts as acting on it: the Home card for this alert stays hidden afterwards.
  const act = () => {
    dismiss(nudge.key)
    onDone()
  }
  return (
    <div>
      <h3 className="font-head m-0 mb-2 flex items-center gap-2" style={{ fontSize: 22 }}><AlertTriangle size={20} color="var(--accent-text)" />{t.title}</h3>
      <p className="m-0 mb-5" style={{ color: 'var(--text-2)' }}>{t.long}</p>
      <Button onClick={act}>Am înțeles</Button>
    </div>
  )
}
