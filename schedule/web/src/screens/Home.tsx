import { AlertTriangle, Bell, ChevronRight, User } from 'lucide-react'
import { nudgeText } from '../lib/nudge'
import { Card, Heading, IconButton } from '../components/ui'
import { useApp, useEmbed, useGo, useWorld } from '../state/AppContext'
import { useLiveFeed } from '../state/LiveFeed'
import { api } from '../api/client'
import { useQuery } from '../api/query'
import { FESTIVAL } from '../theme'
import { count, nightsLabel } from '../lib/ro'
import { hhmm } from '../lib/time'
import { Advice, usePlan } from '../lib/usePlan'
import { Blobs, Grain, cardPalette } from '../wrapped/visuals'

/** A text link inside a card, tall enough to tap; the negative margin keeps the card's bottom padding even. */
const LINK = 'mt-1 -mb-2 inline-flex items-center min-h-[44px] text-[15px] font-semibold'

export default function Home() {
  const embed = useEmbed()
  const go = useGo()
  const W = useWorld()
  const { favsReady, userId, setNudgeOpen } = useApp()
  // The same plan and advice as "Lineup-ul meu". Offline `next` is the first set of the plan, without advice.
  const { entries, next, nextClash, current, advice } = usePlan()
  // The card is the next set; during the last set of the plan nothing is next, so it is the one that is on.
  const shown = next ?? current
  const { nudge, dismissed } = useLiveFeed()
  const hasNudge = !!nudge && !dismissed(nudge.key)
  const nt = nudge && nudgeText(nudge, W)
  // The organizer can hold the Wrapped back (Setări și demo). Nothing is shown until the answer is in, so a
  // held-back Wrapped never flashes; an error (older server) counts as released.
  const demoQ = useQuery('demo', api.demo)
  const wrappedReleased = demoQ.data ? demoQ.data.wrapped_released !== false : !!demoQ.error
  // The Highlights screen's own query, so the count here is what opens there. Nothing is shown until
  // there is at least one clip: an empty entry would only advertise a screen with nothing in it.
  const clips = useQuery(`highlights:${userId}`, api.highlights).data?.length ?? 0

  return (
    <div className="scroll" style={{ padding: `${embed ? 16 : 56}px var(--page-x) 24px` }}>
      <div className="flex items-center justify-between gap-3 mb-5">
        {/* 28 px keeps the heading on one line beside the two buttons down to a 360 px phone, and under the Wrapped title */}
        <Heading lead="Ziua ta" rest="azi" size={28} />
        {!embed && (
          <div className="flex gap-2 shrink-0">
            <IconButton label="Notificări" onClick={() => setNudgeOpen(true)}><Bell size={20} strokeWidth={1.75} /></IconButton>
            <IconButton label="Profil" onClick={() => go('profile')}><User size={20} strokeWidth={1.75} /></IconButton>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-4">
        {wrappedReleased && <WrappedHero onOpen={() => go('wrapped')} />}
        {clips > 0 && (
          <button onClick={() => go('highlights')} className="flex items-center gap-3 px-4 text-left active:opacity-80"
            style={{ minHeight: 56, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-card)' }}>
            <span className="flex-1 min-w-0 text-[16px] font-semibold">Clipurile tale</span>
            <span className="text-[14px] tabular-nums" style={{ color: 'var(--text-2)' }}>{count(clips, 'clip', 'clipuri')}</span>
            <ChevronRight size={20} className="shrink-0" color="var(--text-2)" />
          </button>
        )}
        {(shown || favsReady) && (
          <div>
            {current && next && <p className="m-0 mb-2 text-[14px]" style={{ color: 'var(--text-2)' }}>Acum: {W.artistById(current.artist_id).name} la {W.poiById(current.stage_id).name}</p>}
            {shown ? (
              <Card>
                <div className="text-[15px] mb-1" style={{ color: 'var(--text-2)' }}>{next ? 'Urmează' : 'Acum'}</div>
                <div className="font-head text-[20px] leading-tight">{W.artistById(shown.artist_id).name}</div>
                <div className="mt-2 text-[15px] font-semibold">{W.poiById(shown.stage_id).name}</div>
                <div className="text-[15px] tabular-nums" style={{ color: 'var(--text-2)' }}>{hhmm(shown.start)} – {hhmm(shown.end)}</div>
                {nextClash && <div className="mt-2 text-[14px]" style={{ color: 'var(--text-2)' }}>Se suprapune cu {W.artistById(nextClash.artist_id).name}</div>}
                {advice && <Advice a={advice} />}
                <button onClick={() => go('favorite', 'tab=mine')} className={LINK} style={{ color: 'var(--accent-text)' }}>Vezi lineup-ul meu</button>
              </Card>
            ) : (
              <Card>
                <div className="font-head text-[20px] leading-tight">{entries.length ? 'Nu mai urmează niciun concert' : 'Ziua ta e goală'}</div>
                <div className="mt-1 text-[15px]" style={{ color: 'var(--text-2)' }}>{entries.length ? 'Ai văzut tot ce ai ales pentru azi.' : 'Alege artiști ca să-ți construim ziua.'}</div>
                <button onClick={() => go('favorite', entries.length ? 'tab=mine' : 'tab=all')} className={LINK} style={{ color: 'var(--accent-text)' }}>{entries.length ? 'Vezi lineup-ul meu' : 'Alege artiști'}</button>
              </Card>
            )}
          </div>
        )}
        {hasNudge && nudge && nt && (
          <Card tint>
            <div className="font-head text-[17px] flex items-center gap-2"><AlertTriangle size={18} color="var(--accent-text)" />{nt.title}</div>
            <div className="text-[14px] mt-1" style={{ color: 'var(--text-2)' }}>{nt.short}</div>
            <button onClick={() => setNudgeOpen(true)} className={LINK} style={{ color: 'var(--accent-text)' }}>Vezi alternativa</button>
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
