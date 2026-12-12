import { useNavigate } from 'react-router-dom'
import { Button } from '../components/ui'
import { FESTIVAL } from '../theme'

export default function Splash() {
  const nav = useNavigate()
  return (
    <div className="relative flex-1 overflow-hidden flex flex-col" style={{ background: 'var(--bg)' }}>
      <div className="relative z-10 px-8 pt-28">
        <div className="sub">Festival</div>
        <div className="font-head mt-3" style={{ fontSize: 44, lineHeight: 1.05, fontWeight: 900 }}>{FESTIVAL.name}</div>
        <div className="font-head mt-3" style={{ fontSize: 30, fontWeight: 900, lineHeight: 1.1, color: 'var(--accent-text)' }}>Ziua ta perfectă</div>
        <p className="mt-4" style={{ color: 'var(--text-sub)' }}>Lineup, drumuri scurte și pauze la timp. Toate într-un singur loc.</p>
      </div>
      <div className="absolute left-0 right-0 bottom-10 px-5 z-10"><Button onClick={() => nav('/home')}>Intră în festival</Button></div>
    </div>
  )
}
