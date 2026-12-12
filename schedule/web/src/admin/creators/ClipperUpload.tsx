// "Încarcă un set" inside Creators > Surse video: upload a long recording and David's clipper
// (crowd-analysis/, `python -m highlights serve`, proxied at /clipper) cuts the craziest moments
// into vertical shorts. When a job finishes, its set is added to crowd_analysis_map.json and the
// shorts show up under Momente as drafts waiting for approval.
import { useMemo, useRef, useState } from 'react'
import { errMsg } from '../../api/client'
import { useApp } from '../../state/AppContext'
import { Btn, Notice, Panel, usePoll } from '../overview/common'

type Slot = { night: number; slot_id: string; artist: string; stage_id: string; stage: string; start: string; end: string; has_clips: boolean }
type Exported = { folder: string; craziness: number | null; why: string | null; caption: string }
type Job = {
  id: string; created_at: number; file: string; duration_s: number; night: number; slot_id: string; artist: string
  rights_confirmed: boolean; status: 'queued' | 'running' | 'done' | 'error' | 'interrupted'; stage_label: string
  progress: number; log: string[]; error?: string
  result?: { clips_total: number; exported: Exported[]; rights_blocked: boolean; cost_usd: number }
}
type Health = { ok: boolean; judge_key: boolean; busy: boolean }

async function get<T>(path: string): Promise<T> {
  let res: Response
  try { res = await fetch(`/clipper/api${path}`) } catch { throw new Error('Serviciul de clipuri nu răspunde.') }
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Serviciul de clipuri nu răspunde.')
  return res.json() as Promise<T>
}

/** PUT the raw file with progress (fetch has no upload progress). */
function upload(file: File, onProgress: (p: number) => void) {
  return new Promise<{ upload_id: string; duration_s: number }>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', `/clipper/api/upload?name=${encodeURIComponent(file.name)}`)
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
    xhr.onload = () => {
      let body: { error?: string } & Record<string, unknown> = {}
      try { body = JSON.parse(xhr.responseText) } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as { upload_id: string; duration_s: number })
      else reject(new Error(body.error ?? 'Încărcarea a eșuat.'))
    }
    xhr.onerror = () => reject(new Error('Serviciul de clipuri nu răspunde.'))
    xhr.send(file)
  })
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

export default function ClipperUpload({ stageName }: { stageName: (id: string | null) => string }) {
  const { toast } = useApp()
  const health = usePoll(() => get<Health>('/health'), 10000)
  const slots = usePoll(() => get<Slot[]>('/slots'), 0)
  const jobs = usePoll(() => get<Job[]>('/jobs'), 3000)
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [slotKey, setSlotKey] = useState('')
  const [rights, setRights] = useState(false)
  const [sending, setSending] = useState<number | null>(null)

  const byNight = useMemo(() => {
    const m = new Map<number, Slot[]>()
    for (const s of slots.data ?? []) m.set(s.night, [...(m.get(s.night) ?? []), s])
    return [...m.entries()].sort((a, b) => b[0] - a[0])
  }, [slots.data])

  const submit = async () => {
    const slot = (slots.data ?? []).find((s) => `${s.night}|${s.slot_id}` === slotKey)
    if (!file || !slot) return
    setSending(0)
    try {
      const up = await upload(file, setSending)
      const res = await fetch('/clipper/api/jobs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ upload_id: up.upload_id, night: slot.night, slot_id: slot.slot_id, rights_confirmed: rights }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Nu am putut porni procesarea.')
      toast(`Video încărcat. Procesăm setul ${slot.artist}.`, 'info')
      setFile(null); setSlotKey(''); setRights(false)
      if (fileRef.current) fileRef.current.value = ''
      void jobs.reload()
    } catch (e) {
      toast(errMsg(e), 'error')
    } finally {
      setSending(null)
    }
  }

  const offline = !!health.error && !health.data
  return (
    <Panel title="Încarcă un set"
      note="Un video lung de la un concert devine cele mai tari momente, ca clipuri verticale cu subtitrări. Clipurile apar la Momente, în așteptarea aprobării.">
      {offline ? (
        <Notice>Serviciul de clipuri nu rulează. Pornește-l din folderul crowd-analysis cu <code>python -m highlights serve</code>.</Notice>
      ) : (
        <div className="grid gap-4">
          {health.data && !health.data.judge_key && (
            <Notice>Lipsește cheia Gemini: clipurile se aleg doar după detectoare, fără evaluarea video.</Notice>
          )}
          <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] items-end">
            <label className="grid gap-1.5 text-[13px] font-semibold" style={{ color: 'var(--text-2)' }}>
              Video
              <input ref={fileRef} type="file" accept="video/mp4,video/quicktime,video/x-matroska,video/webm,.mp4,.mov,.mkv,.webm,.m4v"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)} disabled={sending !== null}
                className="text-[14px] font-normal" style={{ color: 'var(--text)' }} />
            </label>
            <label className="grid gap-1.5 text-[13px] font-semibold" style={{ color: 'var(--text-2)' }}>
              Ce set e filmat
              <select value={slotKey} onChange={(e) => setSlotKey(e.target.value)} disabled={sending !== null || !slots.data}
                className="h-9 px-2 text-[14px] font-normal" style={{ background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10 }}>
                <option value="">{slots.loading ? 'Se încarcă' : 'Alege artistul'}</option>
                {byNight.map(([night, list]) => (
                  <optgroup key={night} label={`Noaptea ${night}`}>
                    {list.map((s) => (
                      <option key={s.slot_id} value={`${s.night}|${s.slot_id}`}>
                        {s.start} · {s.artist} · {stageName(s.stage_id) || s.stage}{s.has_clips ? ' · are deja clipuri' : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <Btn tone="primary" onClick={() => void submit()} disabled={!file || !slotKey || sending !== null}>
              {sending === null ? 'Încarcă și procesează' : sending < 1 ? `Se încarcă ${Math.round(sending * 100)}%` : 'Pornește procesarea'}
            </Btn>
          </div>
          <label className="flex items-center gap-2 text-[14px] cursor-pointer select-none">
            <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} disabled={sending !== null} />
            Avem drepturile pentru acest material, deci clipurile pot fi aprobate și publicate
          </label>
          {!rights && file && (
            <div className="text-[13px]" style={{ color: 'var(--text-2)' }}>
              Fără drepturi, clipurile apar marcate „Drepturi blocate, doar pentru test” și nu pot fi aprobate.
            </div>
          )}

          <JobList jobs={jobs.data ?? []} />
        </div>
      )}
    </Panel>
  )
}

function JobList({ jobs }: { jobs: Job[] }) {
  if (!jobs.length) return null
  return (
    <div className="grid gap-2 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
      <div className="text-[13px] font-semibold pt-2" style={{ color: 'var(--text-2)' }}>Procesări</div>
      {jobs.map((j) => (
        <div key={j.id} className="p-3 grid gap-2" style={{ background: 'var(--surface-2)', borderRadius: 10 }}>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-semibold text-[14px]">{j.artist}</span>
            <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Noaptea {j.night} · {j.file} · {mmss(j.duration_s)}</span>
            <span className="ml-auto text-[13px] font-semibold" style={{
              color: j.status === 'done' ? 'var(--green)' : j.status === 'error' || j.status === 'interrupted' ? 'var(--red)' : 'var(--text-sub)',
            }}>{j.status === 'running' ? `${j.stage_label} · ${j.progress}%` : j.stage_label}</span>
          </div>
          {(j.status === 'running' || j.status === 'queued') && (
            <div className="h-1.5 overflow-hidden" style={{ background: 'var(--border)', borderRadius: 999 }} aria-hidden>
              <div className="h-full" style={{ width: `${Math.max(3, j.progress)}%`, background: 'var(--accent)', borderRadius: 999, transition: 'width .6s' }} />
            </div>
          )}
          {j.status === 'error' && <div className="text-[13px]" style={{ color: 'var(--red)' }}>{j.error}</div>}
          {j.status === 'interrupted' && <div className="text-[13px]" style={{ color: 'var(--text-2)' }}>Serviciul a fost oprit în timpul procesării. Încarcă video-ul din nou.</div>}
          {j.status === 'done' && j.result && (
            <div className="grid gap-1 text-[13px]">
              <div style={{ color: 'var(--text-2)' }}>
                {j.result.exported.length} din {j.result.clips_total} clipuri au ajuns la Momente
                {j.result.rights_blocked ? ' (drepturi blocate, doar pentru test)' : ', în așteptarea aprobării'}.
              </div>
              {j.result.exported.map((c) => (
                <div key={c.folder} className="flex gap-2">
                  <span className="tabular-nums font-semibold" style={{ color: 'var(--accent-text)', minWidth: 34 }}>{c.craziness?.toFixed(1)}</span>
                  <span>{c.why ?? c.caption}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
