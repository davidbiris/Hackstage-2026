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
    <Screen title="Profil" embed={embed}>
      <Card className="flex items-center gap-3 mb-6">
        <Avatar id={userId} size={52} />
        <div className="flex-1 min-w-0">
          <div className="font-head text-[18px] truncate">{me?.name ?? '…'}</div>
          <div className="text-[13px] truncate mb-1" style={{ color: 'var(--text-2)' }}>Profil salvat pe acest telefon</div>
          <Pill tone="green" className="!py-0.5 !text-[12px]">ACTIV</Pill>
        </div>
      </Card>

      <div className="flex flex-col gap-3">
        {/* Opens the top live alert, when there is one. */}
        <Button variant="outline" onClick={() => (nudge ? setNudgeOpen(true) : toast('Nicio alertă acum'))}>Vezi alerta de acum</Button>
        <Button onClick={() => go('favorite', 'tab=mine')}>Vezi lineup-ul meu</Button>
        {!embed && <Button variant="outline" onClick={switchProfile}>Schimbă profilul</Button>}
      </div>
      {/* The only way from the phone app to the organizer dashboard, a desktop page outside the phone frame. */}
      {!embed && <button onClick={() => navigate('/admin')} className="block mx-auto mt-6 text-[14px] underline" style={{ color: 'var(--text-2)' }}>Ești organizator? Deschide dashboardul</button>}
    </Screen>
  )
}
