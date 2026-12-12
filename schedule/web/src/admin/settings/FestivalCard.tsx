// Festival configuration, read only, from /api/festival (schedule/contracts/festival.json).
import { makeDay } from '../../lib/time'
import type { FestivalInfo } from '../api'
import { Panel } from '../overview/common'

const kebab = (k: string) => k.replace(/_/g, '-')
/** Same naming as src/theme.ts: nested keys and indexes joined with "-". */
function flatten(v: unknown, name: string, out: [string, string][]) {
  if (typeof v === 'string') out.push([name, v])
  else if (Array.isArray(v)) v.forEach((x, i) => flatten(x, `${name}-${i}`, out))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) flatten(x, name ? `${name}-${kebab(k)}` : `--${kebab(k)}`, out)
  return out
}

const GROUP_LABEL: Record<string, string> = {
  button_outline: 'Buton cu contur', nav: 'Navigare', map: 'Hartă', avatar: 'Avatare', blobs: 'Fundaluri Wrapped', personas: 'Persona',
}

export default function FestivalCard({ f, error }: { f: FestivalInfo | null; error: string | null }) {
  if (!f) return <Panel title="Festival"><div className="text-[14px]" style={{ color: 'var(--text-2)' }}>{error ?? 'Se încarcă'}</div></Panel>
  const theme = f.theme ?? {}
  const base = Object.entries(theme).filter(([, v]) => typeof v === 'string').map(([k, v]) => [`--${kebab(k)}`, v as string] as [string, string])
  const groups = Object.entries(theme).filter(([, v]) => v && typeof v === 'object').map(([k, v]) => [k, flatten(v, `--${kebab(k)}`, [])] as const)

  return (
    <Panel title="Festival" note={<>Doar citire. Se configurează în <code>schedule/contracts/festival.json</code>.</>}>
      <dl className="m-0 grid gap-x-6 gap-y-2 text-[14px] grid-cols-[140px_minmax(0,1fr)]">
        <dt style={{ color: 'var(--text-2)' }}>Nume</dt><dd className="m-0 font-semibold">{f.name}</dd>
        <dt style={{ color: 'var(--text-2)' }}>Hashtag</dt><dd className="m-0">#{f.hashtag}</dd>
        <dt style={{ color: 'var(--text-2)' }}>Noaptea demo</dt><dd className="m-0">{f.demo_night}</dd>
      </dl>

      <h3 className="mt-5 mb-2 text-[14px] font-semibold">Nopți</h3>
      <table className="w-full text-[14px]" style={{ borderCollapse: 'collapse' }}>
        <thead><tr className="text-left" style={{ color: 'var(--text-2)' }}>
          <th className="font-semibold py-1.5 pr-4">Noaptea</th><th className="font-semibold py-1.5 pr-4">Data</th><th className="font-semibold py-1.5 pr-4">Sursa</th><th className="font-semibold py-1.5">Lineup</th>
        </tr></thead>
        <tbody>{f.nights.map((n) => (
          <tr key={n.night} style={{ borderTop: '1px solid var(--border)' }}>
            <td className="py-2 pr-4 tabular-nums">{n.night}{n.night === f.demo_night && <span style={{ color: 'var(--text-2)' }}> (demo)</span>}</td>
            <td className="py-2 pr-4 whitespace-nowrap">{makeDay(n.date).long}</td>
            <td className="py-2 pr-4">{n.source === 'fixture' ? 'fixture (date de test)' : `reală (${n.source})`}</td>
            <td className="py-2 text-[13px] break-all" style={{ color: n.available ? 'var(--text-sub)' : 'var(--amber)' }}>{n.lineup}{!n.available && ' (lipsește)'}</td>
          </tr>
        ))}</tbody>
      </table>

      <h3 className="mt-5 mb-2 text-[14px] font-semibold">Scene</h3>
      <ul className="m-0 p-0 list-none grid gap-2 grid-cols-2">
        {f.stages.map((s) => (
          <li key={s.id} className="text-[14px]"><span className="font-semibold">{s.name}</span> <span style={{ color: 'var(--text-2)' }}>{s.id}</span></li>
        ))}
      </ul>

      <h3 className="mt-5 mb-2 text-[14px] font-semibold">Culorile temei</h3>
      <Swatches items={base} />
      {groups.map(([k, items]) => (
        <div key={k} className="mt-3">
          <div className="mb-1.5 text-[13px]" style={{ color: 'var(--text-2)' }}>{GROUP_LABEL[k] ?? k}</div>
          <Swatches items={items} />
        </div>
      ))}
    </Panel>
  )
}

function Swatches({ items }: { items: [string, string][] }) {
  return (
    <ul className="m-0 p-0 list-none grid gap-x-4 gap-y-1.5 grid-cols-[repeat(auto-fill,minmax(200px,1fr))]">
      {items.map(([token, value]) => (
        <li key={token} className="flex items-center gap-2 min-w-0 text-[12px]">
          <span aria-hidden className="shrink-0" style={{ width: 20, height: 20, borderRadius: 5, background: `var(${token})`, border: '1px solid var(--border)' }} />
          <code className="truncate" style={{ color: 'var(--text-sub)' }} title={`${token}: ${value}`}>{token}</code>
          <span className="ml-auto shrink-0 tabular-nums" style={{ color: 'var(--text-2)' }}>{value}</span>
        </li>
      ))}
    </ul>
  )
}
