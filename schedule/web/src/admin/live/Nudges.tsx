// "Trimise către participanți": active alerts that send people to another place, shown as the attendee
// app shows them. Fields exactly as /live/alerts returns them.
import type { LiveAlert } from '../api'
import { SevTag, byUrgency } from '../overview/common'

export default function Nudges({ alerts, name, online }: { alerts: LiveAlert[] | null; name: (id: string | null | undefined) => string; online: boolean }) {
  const list = (alerts ?? []).filter((a) => a.redirect_poi_id).sort(byUrgency)
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[13px] leading-snug" style={{ color: 'var(--text-2)' }}>
        Sugestiile pe care aplicația participanților le arată pentru fiecare alertă care trimite oamenii în alt loc.
        Acum apar în ecranul de sugestii al aplicației; notificarea push în timp real e un pas următor.
      </p>
      {!online ? (
        <div className="text-[14px]" style={{ color: 'var(--text-2)' }}>Indisponibil cât timp Live ops e offline.</div>
      ) : !list.length ? (
        <div className="text-[14px]" style={{ color: 'var(--text-2)' }}>Nicio alertă activă nu trimite acum oamenii în alt loc.</div>
      ) : (
        <ul className="m-0 p-0 list-none flex flex-col">
          {list.map((a, i) => (
            <li key={a.id} className="py-3 flex flex-col gap-1.5" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
              <div className="flex items-center gap-2"><SevTag s={a.severity} /><span className="text-[12px]" style={{ color: 'var(--text-2)' }}>{a.id}</span></div>
              <div className="text-[14px] leading-snug">
                <span style={{ color: 'var(--text-2)' }}>Din </span><span className="font-semibold">{name(a.poi_id)}</span>
                <span style={{ color: 'var(--text-2)' }}> spre </span><span className="font-semibold">{name(a.redirect_poi_id)}</span>
              </div>
              <div className="text-[13px]" style={{ color: 'var(--text-sub)' }}>
                {a.redirect_walk_min != null ? `${a.redirect_walk_min} min de mers` : 'Timp de mers necunoscut'}
              </div>
              <div className="text-[13px] leading-snug" style={{ color: 'var(--text-2)' }}>{a.action}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
