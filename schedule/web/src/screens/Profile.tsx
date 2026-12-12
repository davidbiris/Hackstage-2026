import { Bell, Pencil, Ticket } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Button, Card, Pill, Screen } from '../components/ui'
import { useApp, useEmbed, useGo } from '../state/AppContext'
import { useLiveFeed } from '../state/LiveFeed'

export default function Profile() {
  const embed = useEmbed()
  const go = useGo()
  const navigate = useNavigate()
  const { userId, me, switchProfile, setNudgeOpen, toast } = useApp()
  const { nudge } = useLiveFeed()
  return (
    <Screen title="Contul meu" embed={embed}>
      <Card className="flex items-center gap-3 mb-6">
        <Avatar id={userId} size={52} />
        <div className="flex-1 min-w-0">
          <div className="font-head text-[18px] truncate">{me?.name ?? '…'}</div>
          <div className="text-[13px] truncate mb-1" style={{ color: 'var(--text-2)' }}>Profil salvat pe acest telefon</div>
          <Pill tone="green" className="!py-0.5 !text-[11px]">ACTIV</Pill>
        </div>
        <button aria-label="Editează" className="grid place-items-center" style={{ width: 40, height: 40, borderRadius: 12, border: '1px solid var(--accent)', color: 'var(--accent)' }}><Pencil size={18} /></button>
      </Card>

      <div className="text-[16px] mb-2" style={{ color: 'var(--text-2)' }}>Bilete și comenzi</div>
      <Card className="!p-0 mb-6">
        {[{ I: Ticket, t: 'Biletele mele' }, { I: Bell, t: 'Notificări' }].map(({ I, t }, i) => (
          <div key={t} className="flex items-center gap-3 px-4 h-14 text-[18px]" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}><I size={22} fill="var(--text)" /> {t}</div>
        ))}
      </Card>

      <div className="flex flex-col gap-3">
        {/* Opens the top live alert; while Live ops is offline, the mocked one. */}
        <Button variant="outline" onClick={() => (nudge ? setNudgeOpen(true) : toast('Nicio alertă live acum'))}>Simulează alertă Live ops</Button>
        <Button onClick={() => go('favorite', 'tab=mine')}>Vezi lineup-ul meu</Button>
        {!embed && <Button variant="outline" onClick={switchProfile}>Schimbă profilul</Button>}
      </div>
      {/* Organizer demo: the dashboard is a desktop page outside the phone frame. */}
      {!embed && <button onClick={() => navigate('/admin')} className="block mx-auto mt-6 text-[14px] underline" style={{ color: 'var(--text-2)' }}>Dashboard organizator</button>}
    </Screen>
  )
}
