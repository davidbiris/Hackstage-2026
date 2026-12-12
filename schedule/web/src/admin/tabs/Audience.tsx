// The "Public" tab: who uses the app, in totals only (GET /api/admin/stats). No endpoint behind it returns
// a user id, a name or a per-user row; minors appear only as a count.
import { admin, type AdminStats, type FestivalInfo, type PersonaLabel } from '../api'
import { Notice, PageTitle, Panel, usePoll } from '../overview/common'
import { HBars, Meter, Tile, pct, shortDate } from '../public/Bars'
import { personaName } from '../../wrapped/personas'
import { count, fmtNum } from '../../lib/ro'

const PERSONAS: PersonaLabel[] = ['front_row_fan', 'partymaker', 'chill_mode', 'gasca_leader', 'explorer', 'headliner_hunter']
const dash = <span style={{ color: 'var(--text-2)' }}>–</span>

export default function Audience() {
  const stats = usePoll(admin.stats, 15000)
  const festival = usePoll(admin.festival, 0)
  const s = stats.data
  return (
    <section className="flex flex-col gap-5">
      <PageTitle title="Public" sub="Doar totaluri: nicio dată despre un participant anume. Minorii sunt numărați doar în totaluri." />
      {stats.error && <Notice>{s ? `Nu am putut reîmprospăta datele: ${stats.error}` : `Statisticile nu răspund: ${stats.error}`}</Notice>}
      <div className="grid gap-4 grid-cols-2 min-[1100px]:grid-cols-4">
        <Tile label="Utilizatori" value={s ? fmtNum(s.users) : dash}>
          {s ? (s.minors > 0 ? `dintre care ${count(s.minors, 'minor', 'minori')}` : 'niciun minor') : stats.loading ? 'Se încarcă' : null}
        </Tile>
        <Tile label="Grupuri" value={s ? fmtNum(s.groups) : dash}>{s && 'găști create în aplicație'}</Tile>
        <Tile label="Prietenii" value={s ? fmtNum(s.friendships) : dash}>{s && 'perechi de prieteni legați'}</Tile>
        <Tile label="Favorite" value={s ? fmtNum(s.favorites_total) : dash}>{s && `seturi salvate în noaptea ${festival.data?.demo_night ?? ''}`.trim()}</Tile>
      </div>
      {s && (
        <div className="grid gap-5 grid-cols-1 min-[1200px]:grid-cols-2 items-start">
          <div className="flex flex-col gap-5 min-w-0">
            <Confirmations s={s} festival={festival.data} />
            <Wrapped s={s} />
          </div>
          <div className="flex flex-col gap-5 min-w-0">
            <Personas s={s} />
            <TopArtists s={s} demoNight={festival.data?.demo_night} />
          </div>
        </div>
      )}
    </section>
  )
}

function Confirmations({ s, festival }: { s: AdminStats; festival: FestivalInfo | null }) {
  const rows = [...s.confirmations].sort((a, b) => a.night - b.night)
  const date = (n: number) => shortDate(festival?.nights.find((x) => x.night === n)?.date)
  const demo = festival?.demo_night
  return (
    <Panel title="Confirmări pe nopți" note="Câți participanți aveau cel puțin un set în program și câți au confirmat măcar unul în cardul de seară.">
      {!rows.length ? (
        <p className="m-0 text-[14px]" style={{ color: 'var(--text-2)' }}>Nicio noapte cu seturi în program încă.</p>
      ) : (
        <table className="w-full text-[14px]" style={{ borderCollapse: 'collapse' }}>
          <thead><tr className="text-left text-[13px]" style={{ color: 'var(--text-2)' }}>
            <th className="font-semibold py-1.5 pr-4">Noaptea</th>
            <th className="font-semibold py-1.5 pr-4 text-right whitespace-nowrap">În program</th>
            <th className="font-semibold py-1.5 pr-4 text-right whitespace-nowrap">Au confirmat</th>
            <th className="font-semibold py-1.5" style={{ width: '38%' }}>Rată</th>
          </tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.night} style={{ borderTop: '1px solid var(--border)' }}>
              <td className="py-2.5 pr-4 whitespace-nowrap">
                <span className="font-semibold">{r.night}</span>
                <span className="ml-2" style={{ color: 'var(--text-2)' }}>{date(r.night)}{r.night === demo ? ', în curs' : ''}</span>
              </td>
              <td className="py-2.5 pr-4 text-right tabular-nums">{fmtNum(r.inferred_users)}</td>
              <td className="py-2.5 pr-4 text-right tabular-nums">{fmtNum(r.confirmed_users)}</td>
              <td className="py-2.5">
                <div className="flex items-center gap-3">
                  <Meter rate={r.rate} label={`Noaptea ${r.night}: ${Math.round(r.rate * 100)}% au confirmat`} />
                  <span className="tabular-nums text-right shrink-0" style={{ width: 40 }}>{Math.round(r.rate * 100)}%</span>
                </div>
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </Panel>
  )
}

function Personas({ s }: { s: AdminStats }) {
  const labelled = PERSONAS.reduce((a, p) => a + (s.personas[p] ?? 0), 0)
  const rows = PERSONAS.map((p) => ({ key: p, label: personaName(p), value: s.personas[p] ?? 0 }))
    .sort((a, b) => b.value - a.value)
    .map((r) => ({ ...r, tip: <><span className="font-semibold">{count(r.value, 'profil', 'profiluri')}</span><span className="block" style={{ color: 'var(--text-2)' }}>{pct(r.value, labelled)} din cei cu personă</span></> }))
  return (
    <Panel title="Profilul publicului"
      note={s.users ? `Persona curentă a fiecărui profil. ${fmtNum(labelled)} din ${fmtNum(s.users)} utilizatori au deja una; ceilalți nu sunt numărați aici.` : 'Persona curentă a fiecărui profil.'}>
      <HBars rows={labelled ? rows : []} labelWidth={150} empty="Niciun profil nu are încă o personă." />
    </Panel>
  )
}

function TopArtists({ s, demoNight }: { s: AdminStats; demoNight?: number }) {
  const rows = s.top_artists.map((a) => ({
    key: a.artist_id, label: a.name, value: a.count,
    tip: <><span className="font-semibold">{count(a.count, 'utilizator', 'utilizatori')}</span><span className="block" style={{ color: 'var(--text-2)' }}>{pct(a.count, s.users)} din toți utilizatorii</span></>,
  }))
  return (
    <Panel title="Cei mai doriți artiști" note={`Câți utilizatori au pus fiecare artist la favorite${demoNight ? ` în noaptea ${demoNight}` : ''}, primii 10.`}>
      <HBars rows={rows} empty="Nimeni nu are încă favorite." />
    </Panel>
  )
}

function Wrapped({ s }: { s: AdminStats }) {
  const { opened, shared } = s.wrapped
  return (
    <Panel title="Wrapped" note="De câte ori a fost deschis și distribuit Wrapped-ul din aplicație.">
      <div className="grid grid-cols-2 gap-4">
        {[['Deschideri', opened], ['Distribuiri', shared]].map(([l, v]) => (
          <div key={l as string} className="min-w-0">
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-2)' }}>{l}</div>
            <div className="mt-1 text-[32px] leading-none font-semibold" style={{ fontFamily: 'var(--font-head)' }}>{fmtNum(v as number)}</div>
          </div>
        ))}
      </div>
      {opened === 0 && shared === 0 && (
        <p className="m-0 mt-4 text-[13px]" style={{ color: 'var(--text-2)' }}>Încă nimeni nu și-a deschis Wrapped-ul. Contorul crește la fiecare deschidere din aplicație.</p>
      )}
    </Panel>
  )
}
