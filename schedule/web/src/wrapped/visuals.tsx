// Wrapped backgrounds and motion (spec section 5): drifting gradient blobs, film grain, count-up numbers, word-by-word text.
import { useEffect, useState, type CSSProperties } from 'react'
import { animate, motion } from 'motion/react'
import { theme } from '../theme'
import { fmtNum } from '../lib/ro'
import type { WrappedCard } from '../api/types'

const kebab = (k: string) => k.replace(/_/g, '-')
const blobVars = (key: keyof typeof theme.blobs) => theme.blobs[key].map((_, i) => `var(--blobs-${kebab(key)}-${i})`)
const personaVars = (label: string) => {
  const p = (theme.personas as Record<string, string[]>)[label]
  return p ? [...p.map((_, i) => `var(--personas-${kebab(label)}-${i})`), 'var(--blobs-persona-default-2)'] : blobVars('persona_default')
}
export const personaColors = (label: string) => {
  const p = (theme.personas as Record<string, string[]>)[label]
  return p ? p.map((_, i) => `var(--personas-${kebab(label)}-${i})`) : ['var(--accent-2)', 'var(--accent)']
}

// Older payloads name the palette by look ("pink", "sunset"); map those onto the theme's blob keys.
const ALIAS: Record<string, keyof typeof theme.blobs> = { sunset: 'numbers', sea: 'lists', blue: 'lists', teal: 'lists', dark: 'moment' }
const BY_TYPE: Record<string, keyof typeof theme.blobs> = { intro: 'intro', outro: 'outro', big_number: 'numbers', moment: 'moment', tease: 'intro', top_list: 'lists', count_tease: 'lists' }

/** Card palette → CSS colour vars. A theme.blobs key, "persona:<label>", or a fallback by card type. */
export function cardPalette(card: WrappedCard): string[] {
  const p = card.palette ?? ''
  if (p.startsWith('persona:')) return personaVars(p.slice(8))
  if (p in theme.blobs) return blobVars(p as keyof typeof theme.blobs)
  if (p === 'persona' || card.type === 'persona') return personaVars(card.props.label ?? '')
  if (card.type === 'summary') return personaVars(card.props.persona ?? '')
  if (p === 'pink') return blobVars(card.type === 'outro' ? 'outro' : 'intro')
  return blobVars(ALIAS[p] ?? BY_TYPE[card.type] ?? 'intro')
}

const SPOTS = [
  { left: '-20%', top: '-10%', size: '85%', path: { x: [0, 40, -20, 0], y: [0, 30, 60, 0] }, dur: 18 },
  { left: '35%', top: '30%', size: '90%', path: { x: [0, -50, 10, 0], y: [0, -30, 40, 0] }, dur: 22 },
  { left: '-10%', top: '60%', size: '80%', path: { x: [0, 60, 20, 0], y: [0, -40, -10, 0] }, dur: 26 },
]

/** 2–3 radial gradients with heavy blur, slowly drifting, over the page colour. */
export function Blobs({ colors }: { colors: string[] }) {
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: 'var(--page)' }} aria-hidden>
      {colors.slice(0, 3).map((c, i) => {
        const s = SPOTS[i]
        return (
          <motion.div key={i} className="absolute"
            style={{ left: s.left, top: s.top, width: s.size, aspectRatio: '1', borderRadius: '50%', background: `radial-gradient(circle, ${c} 0%, transparent 68%)`, filter: 'blur(48px)', opacity: 0.85 }}
            animate={{ x: s.path.x, y: s.path.y, scale: [1, 1.12, 0.94, 1] }}
            transition={{ duration: s.dur, repeat: Infinity, ease: 'easeInOut' }} />
        )
      })}
    </div>
  )
}

/** Film grain: SVG fractal noise at ~8% opacity. */
export function Grain() {
  return (
    <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ opacity: 0.08, mixBlendMode: 'overlay' }} aria-hidden>
      <filter id="wrapped-grain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch" /><feColorMatrix type="saturate" values="0" /></filter>
      <rect width="100%" height="100%" filter="url(#wrapped-grain)" />
    </svg>
  )
}

/** Counts up from 0 over 0.8 s, Romanian formatting (10.400, 6,5). */
export function CountUp({ value, run = true }: { value: number; run?: boolean }) {
  const decimals = Number.isInteger(value) ? 0 : 1
  const [v, setV] = useState(run ? 0 : value)
  useEffect(() => {
    if (!run) { setV(value); return }
    setV(0)
    const a = animate(0, value, { duration: 0.8, ease: 'easeOut', onUpdate: setV })
    return () => a.stop()
  }, [value, run])
  return <>{fmtNum(Number(v.toFixed(decimals)), decimals)}</>
}

/** Text that enters word by word with a slight upward slide. */
export function Words({ text, delay = 0, step = 0.06, className = '', style }: { text: string; delay?: number; step?: number; className?: string; style?: CSSProperties }) {
  return (
    <span className={className} style={style}>
      {text.split(/\s+/).filter(Boolean).map((w, i) => (
        <motion.span key={i} className="inline-block" style={{ marginRight: '0.28em' }}
          initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: delay + i * step, duration: 0.35, ease: 'easeOut' }}>
          {w}
        </motion.span>
      ))}
    </span>
  )
}
