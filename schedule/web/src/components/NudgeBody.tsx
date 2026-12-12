import { AlertTriangle } from 'lucide-react'
// MOCK until live ops: the queue alert is demo content (ids from the map data, names from the world).
import { alerts } from '../mock/data'
import { useApp, useWorld } from '../state/AppContext'
import { Button } from './ui'

export default function NudgeBody({ onDone }: { onDone: () => void }) {
  const { setMoved } = useApp()
  const W = useWorld()
  const a = alerts[0]
  const busy = W.poiById(a.poi_id).name, alt = W.poiById(a.redirect_poi_id).name
  const w = W.walk(a.poi_id, a.redirect_poi_id)
  return (
    <div>
      <h3 className="font-head m-0 mb-2 flex items-center gap-2" style={{ fontSize: 22 }}><AlertTriangle size={20} color="var(--accent-text)" />{busy} e aglomerat</h3>
      <p className="m-0 mb-5" style={{ color: 'var(--text-2)' }}>
        {alt} e {w ? `la ${w.minutes} min (${w.meters} m)` : 'aproape'}, coadă {a.alt_queue_min} min. La {busy} stai ~{a.queue_min} min.
      </p>
      <Button onClick={() => { setMoved(true); onDone() }}>{a.action}</Button>
      <button onClick={onDone} className="w-full mt-3 py-2 text-[15px]" style={{ color: 'var(--text-2)' }}>Mai târziu</button>
    </div>
  )
}
