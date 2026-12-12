// Persona labels and their objects (spec section 4): flat inline SVGs coloured from theme.personas.
import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import genreMap from '../../../../contracts/genre_map.json'
import { personaColors } from './visuals'

const NAMES: Record<string, string> = {
  front_row_fan: 'Front-Row Fan', partymaker: 'Partymaker', chill_mode: 'Chill Mode',
  gasca_leader: 'Gașca Leader', explorer: 'Explorer', headliner_hunter: 'Headliner Hunter',
}
export const genreLabel = (g?: string | null) => (g ? (genreMap.labels as Record<string, string>)[g] ?? g : null)
/** "Front-Row Fan · Latin" (the genre only for front_row_fan). */
export function personaName(label: string, genre?: string | null) {
  const n = NAMES[label] ?? label
  const g = label === 'front_row_fan' ? genreLabel(genre) : null
  return g ? `${n} · ${g}` : n
}

const HI = 'var(--text)', DARK = 'var(--page)'

function Shape({ label, a, b }: { label: string; a: string; b: string }): ReactNode {
  switch (label) {
    case 'front_row_fan': // microphone
      return (<>
        <rect x="88" y="104" width="24" height="70" rx="10" fill={b} />
        <rect x="80" y="96" width="40" height="14" rx="6" fill={DARK} opacity=".55" />
        <circle cx="100" cy="64" r="40" fill={a} />
        {[-24, -12, 0, 12, 24].map((d) => <line key={d} x1={100 + d} y1={30 + Math.abs(d) * 0.5} x2={100 + d} y2={98 - Math.abs(d) * 0.5} stroke={DARK} strokeWidth="3" opacity=".35" />)}
        <ellipse cx="84" cy="48" rx="10" ry="6" fill={HI} opacity=".45" transform="rotate(-30 84 48)" />
      </>)
    case 'partymaker': // disco ball
      return (<>
        <line x1="100" y1="6" x2="100" y2="40" stroke={HI} strokeWidth="3" opacity=".6" />
        <circle cx="100" cy="110" r="70" fill={b} />
        {Array.from({ length: 7 }, (_, r) => Array.from({ length: 7 }, (_, c) => {
          const x = 44 + c * 16, y = 54 + r * 16
          if ((x + 8 - 100) ** 2 + (y + 8 - 110) ** 2 > 66 ** 2) return null
          return <rect key={`${r}${c}`} x={x} y={y} width="14" height="14" rx="2" fill={(r + c) % 3 === 0 ? a : (r * c) % 4 === 1 ? HI : b} opacity={(r * c) % 4 === 1 ? 0.7 : 1} stroke={DARK} strokeOpacity=".25" />
        }))}
      </>)
    case 'chill_mode': // sunglasses
      return (<>
        <path d="M18 84 L182 84" stroke={HI} strokeWidth="8" strokeLinecap="round" />
        <path d="M24 84 h64 v18 a30 30 0 0 1 -64 0Z" fill={a} />
        <path d="M112 84 h64 v18 a30 30 0 0 1 -64 0Z" fill={b} />
        <path d="M88 92 Q100 82 112 92" stroke={HI} strokeWidth="6" fill="none" />
        <path d="M36 92 l22 0 l-16 22Z" fill={HI} opacity=".35" />
        <path d="M124 92 l22 0 l-16 22Z" fill={HI} opacity=".35" />
      </>)
    case 'gasca_leader': // linked wristbands
      return (<>
        <ellipse cx="78" cy="100" rx="48" ry="62" fill="none" stroke={a} strokeWidth="18" transform="rotate(-20 78 100)" />
        <ellipse cx="122" cy="100" rx="48" ry="62" fill="none" stroke={b} strokeWidth="18" transform="rotate(20 122 100)" />
        <rect x="52" y="140" width="24" height="14" rx="3" fill={HI} opacity=".75" transform="rotate(-20 64 147)" />
      </>)
    case 'explorer': // compass
      return (<>
        <circle cx="100" cy="100" r="76" fill={b} />
        <circle cx="100" cy="100" r="62" fill={DARK} opacity=".55" />
        {[0, 90, 180, 270].map((r) => <rect key={r} x="97" y="40" width="6" height="12" fill={HI} opacity=".7" transform={`rotate(${r} 100 100)`} />)}
        <path d="M100 44 L114 100 L100 156 L86 100Z" fill={HI} opacity=".85" />
        <path d="M100 44 L114 100 L86 100Z" fill={a} />
        <circle cx="100" cy="100" r="8" fill={HI} />
      </>)
    case 'headliner_hunter': // crown
      return (<>
        <path d="M30 150 L22 64 L66 100 L100 44 L134 100 L178 64 L170 150Z" fill={a} />
        <rect x="30" y="146" width="140" height="22" rx="6" fill={b} />
        {[22, 100, 178].map((x, i) => <circle key={x} cx={x} cy={i === 1 ? 40 : 60} r="10" fill={b} />)}
        <circle cx="100" cy="118" r="11" fill={HI} opacity=".8" />
        <circle cx="62" cy="126" r="7" fill={HI} opacity=".5" />
        <circle cx="138" cy="126" r="7" fill={HI} opacity=".5" />
      </>)
    default:
      return <circle cx="100" cy="100" r="64" fill={a} />
  }
}

/** The persona's object, floating and turning slowly. */
export function PersonaObject({ label, size = 200, still }: { label: string; size?: number; still?: boolean }) {
  const [a, b] = personaColors(label)
  const svg = <svg viewBox="0 0 200 200" width={size} height={size} aria-hidden><Shape label={label} a={a} b={b} /></svg>
  if (still) return svg
  return (
    <motion.div initial={{ opacity: 0, scale: 0.6, rotate: -40, filter: 'blur(12px)' }} animate={{ opacity: 1, scale: 1, rotate: 0, filter: 'blur(0px)' }} transition={{ duration: 0.9, ease: 'easeOut' }}>
      <motion.div animate={{ y: [0, -10, 0, 8, 0], rotate: [0, 6, 0, -6, 0] }} transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}>
        {svg}
      </motion.div>
    </motion.div>
  )
}
