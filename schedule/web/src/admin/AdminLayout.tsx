// Organizer dashboard shell (/admin): desktop layout outside the phone frame, a sidebar with the tabs,
// and a header with the festival name and the Live ops festival clock (play, pause, speed).
import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Activity, CalendarRange, Clapperboard, House, Pause, Play, Settings, Users, type LucideIcon } from 'lucide-react'
import { errMsg } from '../api/client'
import { Toasts } from '../components/ui'
import { useApp } from '../state/AppContext'
import { FESTIVAL } from '../theme'
import { useAdminClock } from './clock'

export const ADMIN_TABS: { to: string; label: string; icon: LucideIcon; end?: boolean }[] = [
  { to: '/admin', label: 'Acasă', icon: House, end: true },
  { to: '/admin/live', label: 'Live ops', icon: Activity },
  { to: '/admin/lineup', label: 'Lineup', icon: CalendarRange },
  { to: '/admin/creators', label: 'Creators', icon: Clapperboard },
  { to: '/admin/public', label: 'Public', icon: Users },
  { to: '/admin/setari', label: 'Setări și demo', icon: Settings },
]

/** Festival minutes per real second. */
const SPEEDS = [1, 5, 15]

export default function AdminLayout() {
  const { toasts } = useApp()
  // A tab opens at its top: <main> outlives the tab, so it would keep the previous tab's scroll position.
  // Only the path counts; a query change (a sub-tab, the night) stays where the organizer was.
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  useEffect(() => { main.current?.scrollTo(0, 0) }, [pathname])
  // The festival clock provider is mounted once for the whole app, in App.tsx.
  return (
    <div className="flex w-full" style={{ height: '100dvh', background: 'var(--page)', color: 'var(--text)' }}>
      <Sidebar />
      <div className="flex-1 min-w-0 flex flex-col">
        <Header />
        <main ref={main} className="flex-1 min-h-0 overflow-y-auto">
          <div className="mx-auto px-8 py-8 max-[1000px]:px-5" style={{ maxWidth: 1400 }}>
            <Outlet />
          </div>
        </main>
      </div>
      <div className="fixed inset-x-0 top-0 z-50 mx-auto pointer-events-none" style={{ maxWidth: 480 }}><div className="relative"><Toasts toasts={toasts} /></div></div>
    </div>
  )
}

function Sidebar() {
  return (
    <nav aria-label="Secțiuni" className="shrink-0 flex flex-col gap-1 py-5 px-3 w-[232px] max-[1000px]:w-[68px] max-[1000px]:px-2"
      style={{ background: 'var(--bg)', borderRight: '1px solid var(--border)' }}>
      <div className="px-3 pb-5 text-[13px] font-semibold max-[1000px]:hidden" style={{ color: 'var(--text-2)' }}>Dashboard organizator</div>
      {ADMIN_TABS.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} title={label}
          className="flex items-center gap-3 h-11 px-3 text-[15px] font-semibold max-[1000px]:justify-center max-[1000px]:px-0"
          style={({ isActive }) => ({
            borderRadius: 10,
            background: isActive ? 'var(--surface-2)' : 'transparent',
            color: isActive ? 'var(--text)' : 'var(--text-2)',
          })}>
          <Icon size={19} strokeWidth={1.9} className="shrink-0" />
          <span className="truncate max-[1000px]:hidden">{label}</span>
        </NavLink>
      ))}
      <NavLink to="/home" className="mt-auto flex items-center h-10 px-3 text-[14px] max-[1000px]:hidden" style={{ color: 'var(--text-2)' }}>Înapoi în aplicație</NavLink>
    </nav>
  )
}

function Header() {
  const { clock, online, now, setClock } = useAdminClock()
  const { toast } = useApp()
  const [busy, setBusy] = useState(false)
  const change = async (c: Parameters<typeof setClock>[0]) => {
    setBusy(true)
    try { await setClock(c) } catch (e) { toast(errMsg(e), 'error') }
    setBusy(false)
  }
  const ctl = 'h-9 px-3 text-[14px] font-semibold disabled:opacity-40'
  return (
    <header className="shrink-0 flex items-center gap-4 px-8 h-16 max-[1000px]:px-5" style={{ borderBottom: '1px solid var(--border)', background: 'var(--bg)' }}>
      <div className="font-head text-[17px] truncate min-w-0">{FESTIVAL.name}</div>
      <div className="ml-auto flex items-center gap-3">
        {!online && (
          <span className="px-3 py-1 text-[13px] font-semibold whitespace-nowrap" title="Serverul Live ops (port 8000) nu răspunde"
            style={{ background: 'var(--amber-bg)', color: 'var(--amber)', borderRadius: 'var(--r-pill)' }}>Live ops offline</span>
        )}
        <div className="text-right leading-tight">
          <div className="font-head tabular-nums text-[22px]">{now}</div>
          <div className="text-[12px]" style={{ color: 'var(--text-2)' }}>{!online ? 'ora demo din aplicație' : !clock ? 'se încarcă' : clock.running ? 'ora festivalului' : 'ceas oprit'}</div>
        </div>
        {online && clock && (
          <div className="flex items-center gap-2">
            <button disabled={busy} onClick={() => change({ running: !clock.running })} aria-label={clock.running ? 'Oprește ceasul' : 'Pornește ceasul'}
              className="grid place-items-center w-9 h-9 disabled:opacity-40" style={{ border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text)' }}>
              {clock.running ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <div className="flex" role="group" aria-label="Viteza ceasului" style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
              {SPEEDS.map((s) => {
                const on = clock.speed === s
                return (
                  <button key={s} disabled={busy} onClick={() => change({ speed: s })} aria-pressed={on} title={`${s} min de festival pe secundă`}
                    className={ctl} style={{ background: on ? 'var(--surface-2)' : 'transparent', color: on ? 'var(--text)' : 'var(--text-2)' }}>{s}×</button>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </header>
  )
}
