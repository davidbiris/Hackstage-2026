// "Simulare": David's crowd simulation page, embedded as it is (served read only under /team).
import { useState } from 'react'
import { SIM_PAGE_URL } from '../api'

export default function SimEmbed() {
  const [loaded, setLoaded] = useState(false)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-4 flex-wrap">
        <p className="m-0 text-[14px]" style={{ color: 'var(--text-2)' }}>
          Simularea lui David pentru noaptea 3: fiecare punct e un grup de participanți care se mișcă pe hartă. Spațiu pornește și oprește redarea.
        </p>
        <a href={SIM_PAGE_URL} target="_blank" rel="noreferrer" className="text-[14px] font-semibold whitespace-nowrap" style={{ color: 'var(--text-sub)' }}>Deschide separat</a>
      </div>
      <div className="relative overflow-hidden" style={{ height: 'max(560px, calc(100dvh - 300px))', border: '1px solid var(--border)', borderRadius: 'var(--r-card)', background: 'var(--map-bg)' }}>
        {!loaded && (
          <div className="absolute inset-0 grid place-items-center text-center px-6" style={{ color: 'var(--text-2)' }}>
            <div>
              <div className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>Se încarcă simularea…</div>
              <div className="text-[13px] mt-1">Traseele tuturor participanților au în jur de 2,6 MB comprimate, durează câteva secunde.</div>
            </div>
          </div>
        )}
        <iframe src={SIM_PAGE_URL} title="Simularea mulțimii, noaptea 3" onLoad={() => setLoaded(true)}
          className="block w-full h-full border-0" style={{ opacity: loaded ? 1 : 0, transition: 'opacity 200ms' }} />
      </div>
    </div>
  )
}
