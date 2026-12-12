import { useState } from 'react'
import { api, errMsg } from '../api/client'
import { invalidate, useQuery } from '../api/query'
import { Avatar, Button, Card, Heading, StateBox } from '../components/ui'

/** First open on a device: pick an existing profile or create a new one. */
export default function Onboarding({ onPick }: { onPick: (id: string) => void }) {
  const users = useQuery('users:', () => api.users(''))
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const create = async () => {
    if (!name.trim() || busy) return
    setBusy(true); setErr('')
    try {
      const u = await api.createUser(name.trim())
      invalidate('users:')
      onPick(u.id)
    } catch (e) { setErr(errMsg(e)); setBusy(false) }
  }

  return (
    <div className="scroll" style={{ padding: '72px var(--page-x) 32px' }}>
      <div className="mb-2"><Heading lead="Cine" rest="ești?" size={40} /></div>
      <p className="mt-0 mb-6" style={{ color: 'var(--text-2)' }}>Alege profilul tău sau creează unul nou. Rămâne salvat pe acest telefon.</p>
      <StateBox loading={users.loading} error={users.error} onRetry={users.refetch} loadingText="Se încarcă profilurile…" />
      {users.data && users.data.length === 0 && <p className="mt-0 mb-4" style={{ color: 'var(--text-2)' }}>Nu există încă niciun profil.</p>}
      {users.data && users.data.length > 0 && (
        <Card className="!p-0 mb-6">
          {users.data.map((u, i) => (
            <button key={u.id} onClick={() => onPick(u.id)} className="w-full flex items-center gap-3 px-4 h-16 text-left active:opacity-80" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
              <Avatar id={u.id} size={40} /><span className="flex-1 text-[17px]">{u.name}</span>
            </button>
          ))}
        </Card>
      )}
      {!creating ? (
        <Button variant="outline" onClick={() => setCreating(true)}>Profil nou</Button>
      ) : (
        <div>
          <div className="mb-2"><Heading lead="Profil" rest="nou" size={22} /></div>
          <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} autoFocus maxLength={40} placeholder="Numele tău"
            className="w-full px-4 h-[52px] mb-3 outline-none" style={{ background: 'var(--surface-2)', borderRadius: 16, color: 'var(--text)' }} />
          {err && <p className="mt-0 mb-3 text-[14px]" style={{ color: 'var(--red)' }}>{err}</p>}
          <Button onClick={create}>{busy ? 'Se creează…' : 'Continuă'}</Button>
        </div>
      )}
    </div>
  )
}
