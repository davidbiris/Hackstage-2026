import { AlertTriangle, Bell, ChevronRight, MoonStar, RefreshCw, User } from 'lucide-react'
// MOCK: the lineup-changed card is demo content (names resolved from the world). The queue nudge is live (state/LiveFeed.tsx).
import { lineup_changes } from '../mock/data'
import { nextShow, whereAt } from '../lib/plan'
import { nudgeText } from '../lib/nudge'
import { Walk } from '../components/WalkSegment'
import { Avatar, Card, Heading, IconButton, SearchField } from '../components/ui'
import { useApp, useEmbed, useFriendFavs, useGo, useWorld } from '../state/AppContext'
import { useNow } from '../state/LiveClock'
import { useLiveFeed } from '../state/LiveFeed'
import { api } from '../api/client'
import { useQuery } from '../api/query'
import { FESTIVAL } from '../theme'
import { nightsLabel } from '../lib/ro'
import { Blobs, Grain, cardPalette } from '../wrapped/visuals'

export default function Home() {
  const embed = useEmbed()
  const go = useGo()
  const W = useWorld()
  const { favs, favsReady, setNudgeOpen, friendsQ } = useApp()
  const now = useNow()
  const { nudge, dismissed } = useLiveFeed()
  const { byId } = useFriendFavs()
  const mine = [...favs]
  const next = nextShow(mine, W, now)
  const here = whereAt(mine, W, now)?.poi_id
  const w = next && here ? W.walk(here, next.poi_id) : null
  const changes = lineup_changes.filter((c) => favs.has(c.slot_id) && W.slotById(c.slot_id))
  // Live alerts show to everyone; the offline mock only once there is a plan to move a break in.
  const hasNudge = !!nudge && !dismissed(nudge.key) && (nudge.live || favs.size > 0)
  const nt = nudge && nudgeText(nudge, W)
  const friends = friendsQ.data?.friends ?? []
  // The organizer can hold the Wrapped back (Setări și demo). Unknown (error, older server) = released.
  const demoQ = useQuery('demo', api.demo)
  const wrappedReleased = demoQ.data?.wrapped_released !== false

  return (
    <div className="scroll" style={{ padding: `${embed ? 16 : 56}px var(--page-x) 24px` }}>
      {!embed && (
        <div className="flex items-center gap-3 mb-6">
          <SearchField placeholder="Caută artist, scenă, prieten…" />
          <IconButton label="Notificări" onClick={() => setNudgeOpen(true)}><Bell size={20} strokeWidth={1.75} /></IconButton>
          <IconButton label="Profil" onClick={() => go('profile')}><User size={20} strokeWidth={1.75} /></IconButton>
        </div>
      )}
      <div className="mb-5"><Heading lead="Ziua ta" rest="azi" size={40} /></div>
      <div className="flex flex-col gap-4">
        {wrappedReleased && <WrappedHero onOpen={() => go('wrapped')} />}
        <Card onClick={() => go('tonight')} className="flex items-center gap-3">
          <MoonStar size={22} color="var(--accent-text)" />
          <div className="flex-1">
            <div className="font-head text-[17px]">Confirmă seara</div>
            <div className="text-[14px]" style={{ color: 'var(--text-2)' }}>Spune la ce seturi ai fost</div>
          </div>
          <ChevronRight size={20} color="var(--text-2)" />
        </Card>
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
        {hasNudge && nudge && nt && (
          <Card tint>
            <div className="font-head text-[17px] flex items-center gap-2"><AlertTriangle size={18} color="var(--accent-text)" />{nt.title}</div>
            <div className="text-[14px] mt-1" style={{ color: 'var(--text-2)' }}>{nt.short}</div>
            <button onClick={() => setNudgeOpen(true)} className="mt-2 text-[15px] font-semibold" style={{ color: 'var(--accent-text)' }}>{nudge.live ? 'Vezi alternativa' : 'Mută pauza'}</button>
          </Card>
        )}
        <div>
          <div className="mb-3"><Heading lead="Prietenii" rest="acum" size={22} /></div>
          {friendsQ.loading && <div style={{ color: 'var(--text-2)' }}>Se încarcă…</div>}
          {friendsQ.error && !friendsQ.data && <div style={{ color: 'var(--text-2)' }}>Nu am putut încărca prietenii.</div>}
          {friendsQ.data && friends.length === 0 && <div className="text-[15px]" style={{ color: 'var(--text-2)' }}>Încă niciun prieten. Adaugă din tab-ul Prieteni.</div>}
          <div className="hscroll -mx-5 px-5">
            {friends.map((f) => {
              const at = whereAt(byId[f.id] ?? [], W, now)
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

/** Wrapped entry point: "{festival} Wrapped", the number of nights, "Hai!". */
function WrappedHero({ onOpen }: { onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="relative overflow-hidden text-left active:opacity-90" style={{ borderRadius: 'var(--r-card)', minHeight: 188 }}>
      <Blobs colors={cardPalette({ type: 'intro', duration_ms: 0, props: {} })} />
      <Grain />
      <div className="relative flex flex-col justify-between h-full p-5" style={{ minHeight: 188 }}>
        <div>
          <div className="font-head" style={{ fontSize: 30, fontWeight: 900, lineHeight: 1 }}>{FESTIVAL.name} Wrapped</div>
          <div className="mt-2 text-[16px] font-semibold">{nightsLabel(FESTIVAL.nights)}</div>
        </div>
        <span className="self-start mt-5 px-6 py-2.5 font-head text-[15px]" style={{ background: 'var(--text)', color: 'var(--page)', borderRadius: 'var(--r-pill)', fontWeight: 900 }}>Hai!</span>
      </div>
    </button>
  )
}
