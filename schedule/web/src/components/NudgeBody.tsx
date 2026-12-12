import { AlertTriangle } from 'lucide-react'
// MOCK until scheduler: the queue alert and its break are static demo content, not derived from the real lineup.
import { alerts, poiById, walkBetween } from '../mock/data'
import { useApp } from '../state/AppContext'
import { Button } from './ui'

export default function NudgeBody({ onDone }: { onDone: () => void }) {
  const { setMoved } = useApp()
  const a = alerts[0]
  const w = walkBetween(a.poi_id, a.alt_poi_id)
  return (
    <div>
      <h3 className="font-head m-0 mb-2 flex items-center gap-2" style={{ fontSize: 22 }}><AlertTriangle size={20} color="var(--accent-text)" />{poiById(a.poi_id).name} e aglomerat</h3>
      <p className="m-0 mb-5" style={{ color: 'var(--text-2)' }}>
        {poiById(a.alt_poi_id).name} e la {w.minutes} min ({w.meters} m), coadă {a.alt_queue_min} min. La {poiById(a.poi_id).name} stai ~{a.queue_min} min.
      </p>
      <Button onClick={() => { setMoved(true); onDone() }}>Mută pauza</Button>
      <button onClick={onDone} className="w-full mt-3 py-2 text-[15px]" style={{ color: 'var(--text-2)' }}>Mai târziu</button>
    </div>
  )
}
