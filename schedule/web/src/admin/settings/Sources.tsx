// Video sources: David's clipper sets as /api/admin/sources sees them.
import { admin } from '../api'
import { Panel, usePoll } from '../overview/common'

export default function Sources({ stageName }: { stageName: (id: string | null) => string }) {
  const src = usePoll(admin.sources, 0)
  const rows = src.data ?? []
  return (
    <Panel title="Surse video" note="Seturile filmate pentru Creators, din schedule/contracts/crowd_analysis_map.json."
      right={<button className="text-[13px] font-semibold hover:underline" style={{ color: 'var(--text-2)' }} onClick={() => void src.reload()}>Reîncarcă</button>}>
      {src.error ? (
        <div className="text-[14px]" style={{ color: 'var(--text-2)' }}>{src.error}</div>
      ) : src.loading ? (
        <div className="text-[14px]" style={{ color: 'var(--text-2)' }}>Se încarcă</div>
      ) : !rows.length ? (
        <div className="text-[14px]" style={{ color: 'var(--text-2)' }}>
          Nicio sursă încă: intrările se adaugă în <code>schedule/contracts/crowd_analysis_map.json</code> după ce clipurile lui David sunt pe acest laptop.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[14px]" style={{ borderCollapse: 'collapse' }}>
            <thead><tr className="text-left" style={{ color: 'var(--text-2)' }}>
              {['Set', 'Noaptea', 'Scena', 'Slot', 'Artist', 'Conectat', 'Clipuri', 'Blocate', 'Cifre măsurate'].map((h, i) => (
                <th key={h} className={`font-semibold py-1.5 pr-4 ${i >= 6 ? 'text-right' : ''}`}>{h}</th>
              ))}
            </tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={`${r.set_dir}-${i}`} style={{ borderTop: '1px solid var(--border)' }}>
                <td className="py-2 pr-4"><code>{r.set_dir ?? '–'}</code></td>
                <td className="py-2 pr-4 tabular-nums">{r.night ?? '–'}</td>
                <td className="py-2 pr-4">{r.poi_id ? stageName(r.poi_id) : '–'}</td>
                <td className="py-2 pr-4">{r.slot_id ?? '–'}</td>
                <td className="py-2 pr-4">{r.artist ?? '–'}</td>
                <td className="py-2 pr-4" style={{ color: r.connected ? 'var(--text)' : 'var(--amber)' }}>{r.connected ? 'da' : 'nu (lipsește clips.json)'}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{r.clips}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{r.blocked}</td>
                <td className="py-2 pr-4 text-right tabular-nums" title="Clipuri cu cifra luată din numerele măsurate pe artist; restul au cifra oficială a setului sau nicio cifră">{r.measured ?? 0} din {r.clips}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}
