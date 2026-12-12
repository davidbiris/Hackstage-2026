import { AlertTriangle, Bell, ChevronRight, RefreshCw, User } from 'lucide-react'
// MOCK until scheduler: the lineup-changed card and the queue nudge below are static demo content.
import { lineup_changes } from '../mock/data'
import { nextShow, whereAt } from '../lib/plan'
import { Walk } from '../components/WalkSegment'
import { Avatar, Card, Heading, IconButton, SearchField } from '../components/ui'
import { useApp, useEmbed, useFriendFavs, useGo, useWorld } from '../state/AppContext'

export const Logo = () => (
  <svg width="44" height="44" viewBox="0 0 44 44" aria-label="Logo">
    <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#76F94C" /><stop offset="1" stopColor="#D63AF0" /></linearGradient></defs>
    <circle cx="22" cy="22" r="22" fill="#15171C" /><circle cx="22" cy="22" r="21" fill="none" stroke="#2A2D33" />
    <circle cx="22" cy="23" r="9" fill="url(#lg)" />
    <ellipse cx="22" cy="23" rx="16" ry="4.5" fill="none" stroke="#fff" strokeWidth="1.8" transform="rotate(-18 22 23)" opacity=".9" />
  </svg>
)

export default function Home() {
  const embed = useEmbed()
  const go = useGo()
  const W = useWorld()
  const { favs, favsReady, moved, setNudgeOpen, friendsQ } = useApp()
  const { byId } = useFriendFavs()
  const mine = [...favs]
  const next = nextShow(mine, W)
  const here = whereAt(mine, W)?.poi_id
  const w = next && here ? W.walk(here, next.poi_id) : null
  const changes = lineup_changes.filter((c) => favs.has(c.slot_id))
  const hasNudge = !moved && favs.size > 0
  const friends = friendsQ.data?.friends ?? []

  return (
    <div className="scroll" style={{ padding: `${embed ? 16 : 56}px var(--page-x) 24px` }}>
      {!embed && (
        <div className="flex items-center gap-3 mb-6">
          <Logo />
          <SearchField placeholder="Caută artist, scenă, prieten…" />
          <IconButton label="Notificări" onClick={() => setNudgeOpen(true)}><Bell size={20} strokeWidth={1.75} /></IconButton>
          <IconButton label="Profil" onClick={() => go('profile')}><User size={20} strokeWidth={1.75} /></IconButton>
        </div>
      )}
      <div className="mb-5"><Heading lead="Ziua ta" rest="azi" size={40} /></div>
      <div className="flex flex-col gap-4">
        {favsReady && !next && (
          <Card>
            <div className="font-head text-[20px] leading-tight">{favs.size ? 'Nu mai urmează niciun concert' : 'Ziua ta e goală'}</div>
            <div className="mt-1 text-[15px]" style={{ color: 'var(--text-2)' }}>{favs.size ? 'Ai văzut tot ce ai ales pentru azi.' : 'Alege artiști ca să-ți construim ziua.'}</div>
            <button onClick={() => go('favorite', favs.size ? 'tab=mine' : 'tab=all')} className="mt-3 text-[15px] font-semibold" style={{ color: 'var(--accent-text)' }}>{favs.size ? 'Vezi ziua mea' : 'Alege artiști'}</button>
          </Card>
        )}
        {next && (
          <Card>
            <div className="text-[15px] mb-1" style={{ color: 'var(--text-2)' }}>Urmează</div>
            <div className="font-head text-[22px] leading-tight">{next.label}</div>
            <div className="mt-1 text-[15px]" style={{ color: 'var(--text-2)' }}>{next.start} – {next.end}</div>
            <div className="mt-2 font-semibold text-[15px]" style={{ color: 'var(--accent-text)' }}>{W.poiById(next.poi_id).name}</div>
            {w && <div className="mt-1 text-[14px]" style={{ color: 'var(--text-2)' }}><Walk minutes={w.minutes} meters={w.meters} /></div>}
            <button onClick={() => go('favorite', 'tab=mine')} className="mt-3 text-[15px] font-semibold" style={{ color: 'var(--accent-text)' }}>Vezi ziua mea</button>
          </Card>
        )}
        {hasNudge && (
          <Card tint>
            <div className="font-head text-[17px] flex items-center gap-2"><AlertTriangle size={18} color="var(--accent-text)" />Bar Nord e aglomerat</div>
            <div className="text-[14px] mt-1" style={{ color: 'var(--text-2)' }}>Bar Plajă e aproape, coadă 2 min.</div>
            <button onClick={() => setNudgeOpen(true)} className="mt-2 text-[15px] font-semibold" style={{ color: 'var(--accent-text)' }}>Mută pauza</button>
          </Card>
        )}
        <div>
          <div className="mb-3"><Heading lead="Prietenii" rest="acum" size={22} /></div>
          {friendsQ.loading && <div style={{ color: 'var(--text-2)' }}>Se încarcă…</div>}
          {friendsQ.error && !friendsQ.data && <div style={{ color: 'var(--text-2)' }}>Nu am putut încărca prietenii.</div>}
          {friendsQ.data && friends.length === 0 && <div className="text-[15px]" style={{ color: 'var(--text-2)' }}>Încă niciun prieten. Adaugă din tab-ul Prieteni.</div>}
          <div className="hscroll -mx-5 px-5">
            {friends.map((f) => {
              const at = whereAt(byId[f.id] ?? [], W)
              return (
              <button key={f.id} className="shrink-0 flex flex-col items-center gap-1 py-1" style={{ width: 96 }} onClick={() => go('friends')}>
                <Avatar id={f.id} size={48} />
                <div className="text-[14px] font-semibold">{f.name.split(' ')[0]}</div>
                <div className="text-[11px] text-center leading-tight" style={{ color: 'var(--text-2)' }}>{at ? W.poiById(at.poi_id).name : 'Nicio scenă acum'}</div>
              </button>
              )
            })}
          </div>
        </div>
        {changes.length > 0 && (
          <Card onClick={() => go('favorite', 'tab=mine')} className="flex items-center gap-3">
            <div className="flex-1">
              <div className="font-head text-[17px] flex items-center gap-2"><RefreshCw size={18} color="var(--accent-text)" />Lineup-ul s-a schimbat</div>
              <div className="text-[14px]" style={{ color: 'var(--text-2)' }}>{changes.length} {changes.length === 1 ? 'modificare' : 'modificări'} în Lineup-ul meu</div>
            </div>
            <ChevronRight size={20} color="var(--text-2)" />
          </Card>
        )}
      </div>
    </div>
  )
}
