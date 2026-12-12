// The "Live ops" tab: Marius's /ops page embedded as it is, plus the nudges the attendee app shows for
// the active alerts. ?poi=<id> (from Acasă) can't reach his page, so it is named in a note above it.
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { admin, live, OPS_DASHBOARD_URL } from '../api'
import { useAdminClock } from '../clock'
import { Btn, Notice, Panel, placeNamer, usePoll } from '../overview/common'
import Nudges from '../live/Nudges'

const START_CMD = '.venv\\Scripts\\python -m uvicorn server:app --app-dir ops-dashboard --port 8000'
const INSTALL_CMD = '.venv\\Scripts\\python -m pip install -r ops-dashboard\\requirements.txt'

// Marius's page (map, zones, cameras and the camera picture) needs about 1100 px to sit side by side, so the
// nudges go beside it only on very wide screens; otherwise they fold into a bar above and the page gets the full width.
function useWide(q = '(min-width: 1760px)') {
  const [wide, setWide] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [q])
  return wide
}

export default function LiveOps() {
  const { online } = useAdminClock()
  const [params] = useSearchParams()
  const poi = params.get('poi')
  const wide = useWide()
  const [open, setOpen] = useState(false)

  const pois = usePoll(() => (online ? live.pois() : Promise.resolve(null)), 0, [online])
  const world = usePoll(admin.world, 0)
  const alerts = usePoll(() => (online ? live.alerts('active') : Promise.resolve(null)), online ? 3000 : 0, [online])
  const name = placeNamer(pois.data, world.data?.pois)
  const nudgeCount = (alerts.data ?? []).filter((a) => a.redirect_poi_id).length

  if (!online) return <Offline />

  const frame = (
    <iframe title="Live ops: harta alertelor" src={OPS_DASHBOARD_URL} className="block w-full h-full"
      style={{ border: '1px solid var(--border)', borderRadius: 14, background: 'var(--bg)' }} />
  )
  const nudges = <Nudges alerts={alerts.data} name={name} online={online && !alerts.error} />

  return (
    <section className="flex flex-col gap-3" style={{ height: 'calc(100dvh - 64px - 64px)', minHeight: 560 }}>
      <div className="flex items-center gap-3 flex-wrap">
        <h1 className="font-head m-0" style={{ fontSize: 24, fontWeight: 900 }}>Live ops</h1>
        {poi && (
          <span className="text-[14px]" style={{ color: 'var(--text-sub)' }}>
            Ai venit pentru <span className="font-semibold" style={{ color: 'var(--text)' }}>{name(poi)}</span>. Caută locul pe hartă sau în lista de alerte din dreapta hărții.
          </span>
        )}
        <a href={OPS_DASHBOARD_URL} target="_blank" rel="noreferrer" className="ml-auto text-[13px] font-semibold hover:underline" style={{ color: 'var(--text-2)' }}>Deschide pagina separat</a>
      </div>
      {wide ? (
        <div className="flex-1 min-h-0 grid gap-4 grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-h-0">{frame}</div>
          <Panel title="Trimise către participanți" className="min-h-0 overflow-y-auto">{nudges}</Panel>
        </div>
      ) : (
        <>
          <div className="shrink-0" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14 }}>
            <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full flex items-center gap-2 px-4 h-11 text-left">
              <span className="font-head text-[14px]" style={{ fontWeight: 800 }}>Trimise către participanți</span>
              <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>{nudgeCount} active</span>
              <span className="ml-auto" style={{ color: 'var(--text-2)' }}>{open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</span>
            </button>
            {open && <div className="px-4 pb-4 max-h-[40vh] overflow-y-auto">{nudges}</div>}
          </div>
          <div className="flex-1 min-h-[420px]">{frame}</div>
        </>
      )}
    </section>
  )
}

function Offline() {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(START_CMD); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* no clipboard */ }
  }
  return (
    <section className="flex flex-col gap-5" style={{ maxWidth: 760 }}>
      <h1 className="font-head m-0" style={{ fontSize: 28, fontWeight: 900 }}>Live ops</h1>
      <Notice>Serverul Live ops nu răspunde pe portul 8000, așa că harta alertelor nu se poate afișa.</Notice>
      <Panel title="Pornește serverul" note="Din rădăcina repository-ului, în PowerShell, cu mediul .venv al proiectului.">
        <div className="flex flex-col gap-3 text-[14px]">
          <div>
            <div className="mb-1.5" style={{ color: 'var(--text-2)' }}>O singură dată, instalarea:</div>
            <code className="block px-3 py-2 text-[13px] overflow-x-auto whitespace-pre" style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8 }}>{INSTALL_CMD}</code>
          </div>
          <div>
            <div className="mb-1.5" style={{ color: 'var(--text-2)' }}>Apoi, la fiecare pornire:</div>
            <code className="block px-3 py-2 text-[13px] overflow-x-auto whitespace-pre" style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8 }}>{START_CMD}</code>
          </div>
          <div className="flex items-center gap-3">
            <Btn onClick={copy}>{copied ? 'Copiată' : 'Copiază comanda de pornire'}</Btn>
            <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Pagina se reîncarcă singură când serverul răspunde (verificare la 10 s).</span>
          </div>
        </div>
      </Panel>
    </section>
  )
}
