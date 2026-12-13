// Wrapped card components (spec sections 3 and 5). Each renders only what its payload props give.
import type { ComponentType, ReactNode } from 'react'
import { MotionConfig, motion } from 'motion/react'
import { Button } from '../components/ui'
import type { WrappedCard } from '../api/types'
import { count, fmtNum } from '../lib/ro'
import { Blobs, CountUp, Grain, Words, cardPalette } from './visuals'
import { PersonaObject, personaName } from './personas'

export interface CardProps {
  card: WrappedCard
  /** The card's clip is playing behind it (video cards only). */
  hasVideo: boolean
  onStart: () => void
  onHighlights: () => void
  onClose: () => void
}

/** Background + content area below the player's top bar. With prefers-reduced-motion, slides, scales and drifts are left out (fades stay). */
function Frame({ card, bg = true, children, className = 'justify-center' }: { card: WrappedCard; bg?: boolean; children: ReactNode; className?: string }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="absolute inset-0">
        {bg && <Blobs colors={cardPalette(card)} />}
        {bg && <Grain />}
        <div className={`absolute inset-0 flex flex-col ${className}`} style={{ padding: '96px 28px 40px' }}>{children}</div>
      </div>
    </MotionConfig>
  )
}

const display = { fontFamily: 'var(--font-head)', fontWeight: 900, textTransform: 'uppercase', lineHeight: 0.95, letterSpacing: '-.01em' } as const

/**
 * Title size that keeps the longest word on one line: at most `max` px, otherwise a share of the box width
 * (about 0.8 em per capital plus the 0.28 em gap Words puts after each word). "HACKSTAGE" in a 334 px box: about 44 px.
 */
const fitTitle = (title: string, max: number) => {
  const longest = Math.max(1, ...title.split(/\s+/).map((w) => w.length))
  return `min(${max}px, ${(100 / (longest * 0.8 + 0.3)).toFixed(2)}cqw)`
}

function IntroCard({ card, onStart }: CardProps) {
  const p = card.props
  return (
    <Frame card={card} className="justify-between">
      <div className="mt-16" style={{ containerType: 'inline-size' }}>
        {p.name && <div className="sub mb-4">{p.name}</div>}
        <Words text={p.title ?? ''} style={{ ...display, fontSize: fitTitle(p.title ?? '', 54), display: 'block' }} step={0.12} />
        {p.subtitle && <motion.div className="font-head mt-5" style={{ fontSize: 26, color: 'var(--accent-text)' }}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6 }}>{p.subtitle}</motion.div>}
        {p.line && <motion.p className="m-0 mt-6 text-[17px] leading-snug" style={{ color: 'var(--text-sub)', maxWidth: '30ch' }}
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9, duration: 0.25 }}>{p.line}</motion.p>}
      </div>
      {p.cta && <Button onClick={onStart}>{p.cta}</Button>}
    </Frame>
  )
}

function TeaseCard({ card }: CardProps) {
  const lines: string[] = card.props.lines ?? [card.props.text, card.props.sub].filter(Boolean)
  return (
    <Frame card={card}>
      {lines.map((l, i) => <Words key={i} text={l} delay={i * 0.9} style={{ ...display, fontSize: i ? 28 : 38, display: 'block', marginTop: i ? 20 : 0, color: i ? 'var(--text-sub)' : 'var(--text)' }} />)}
    </Frame>
  )
}

function BigNumberCard({ card }: CardProps) {
  const p = card.props
  return (
    <Frame card={card}>
      <div style={{ ...display, fontSize: typeof p.value === 'number' && p.value >= 1000 ? 88 : 132 }}>
        {typeof p.value === 'number' ? <CountUp value={p.value} /> : p.value}
      </div>
      {p.unit && <Words text={p.unit} delay={0.5} style={{ ...display, fontSize: 30, display: 'block', marginTop: 16 }} />}
      {p.sub && <motion.p className="m-0 mt-5 text-[18px]" style={{ color: 'var(--text-sub)' }}
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.1 }}>{p.sub}</motion.p>}
    </Frame>
  )
}

function MomentCard({ card, hasVideo }: CardProps) {
  const p = card.props
  // No crowd figure for this moment (count: null): the card keeps the clip, the artist and the time, without a number.
  const n = typeof p.count === 'number' ? p.count : null
  const people = n === null ? null : String(p.count_text ?? count(n, 'om', 'oameni')).replace(/^[\d.,]+\s*/, '')
  return (
    <Frame card={card} bg={!hasVideo} className="justify-end">
      {hasVideo && <div className="absolute inset-x-0 bottom-0" style={{ height: '62%', background: 'linear-gradient(to bottom, transparent, color-mix(in srgb, var(--page) 80%, transparent) 45%, var(--page))' }} />}
      <div className="relative">
        {n !== null && <div style={{ ...display, fontSize: 92 }}><CountUp value={n} /></div>}
        {people && <div className="font-head mt-2" style={{ fontSize: 24 }}>{people}</div>}
        <Words text={`${p.verb ?? ''} ${p.artist ?? ''}`} delay={0.5} style={{ ...display, fontSize: 34, display: 'block', marginTop: 6, color: 'var(--accent-text)' }} />
        {p.when && <div className="mt-4 text-[17px]" style={{ color: 'var(--text-sub)' }}>{p.when}</div>}
        {p.badge && <motion.div className="font-head mt-5 text-[17px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.4 }}>{p.badge}</motion.div>}
      </div>
    </Frame>
  )
}

function PersonaCard({ card }: CardProps) {
  const p = card.props
  return (
    <Frame card={card}>
      <div className="flex justify-center mb-6"><PersonaObject label={p.label} size={210} /></div>
      <Words text={p.title ?? personaName(p.label, p.genre)} delay={0.7} step={0.1} style={{ ...display, fontSize: 40, display: 'block' }} />
      {p.copy && <motion.p className="m-0 mt-5 text-[18px] leading-snug" style={{ color: 'var(--text-sub)' }}
        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.4, duration: 0.5 }}>{p.copy}</motion.p>}
    </Frame>
  )
}

/** A reveal message: a headline and at most one follow-up line (server copy.ts, personal or festival-wide). */
function RevealCard({ card }: CardProps) {
  const [head, follow] = ((card.props.lines ?? []) as string[]).filter(Boolean)
  const step = 0.07
  return (
    <Frame card={card}>
      <div style={{ containerType: 'inline-size' }}>
        {head && <Words text={head} step={step} style={{ ...display, fontSize: fitTitle(head, 34), lineHeight: 1.02, display: 'block' }} />}
        {follow && <motion.p className="m-0 mt-5 text-[19px] leading-snug" style={{ color: 'var(--text-sub)' }}
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 + head.split(/\s+/).length * step, duration: 0.25 }}>{follow}</motion.p>}
      </div>
    </Frame>
  )
}

/** The 9:16 share layout: name, persona, 4 numbers, top artists, my moment. */
function SummaryCard({ card }: CardProps) {
  const p = card.props
  const nums: { value: number; label: string }[] = (p.numbers ?? []).slice(0, 4)
  const artists: string[] = (p.top_artists ?? []).slice(0, 3)
  return (
    <Frame card={card} className="items-center justify-center">
      <motion.div className="relative flex flex-col overflow-hidden" initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5 }}
        style={{ height: '100%', maxHeight: 600, aspectRatio: '9 / 16', maxWidth: '100%', padding: 22, borderRadius: 24, background: 'color-mix(in srgb, var(--page) 72%, transparent)', border: '1px solid color-mix(in srgb, var(--text) 14%, transparent)' }}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="sub">{p.name}</div>
            <div className="mt-2" style={{ ...display, fontSize: 24, lineHeight: 1.05 }}>{p.persona_title ?? personaName(p.persona, p.genre)}</div>
          </div>
          <PersonaObject label={p.persona} size={64} still />
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-4 mt-6">
          {nums.map((x, i) => (
            <div key={i}>
              <div style={{ ...display, fontSize: 40 }}>{fmtNum(x.value)}</div>
              <div className="text-[13px] mt-1" style={{ color: 'var(--text-sub)' }}>{x.label}</div>
            </div>
          ))}
        </div>
        {artists.length > 0 && (
          <div className="mt-6">
            <div className="sub mb-2">Top artiști</div>
            {artists.map((a, i) => (
              <div key={a} className="flex items-baseline gap-3 py-1">
                <span className="font-head text-[14px]" style={{ color: 'var(--accent-text)', width: 14 }}>{i + 1}</span>
                <span className="font-head text-[17px] truncate">{a}</span>
              </div>
            ))}
          </div>
        )}
        {p.moment?.artist && (
          <div className="mt-auto pt-4">
            <div className="sub mb-1">Momentul meu</div>
            <div className="text-[15px]">{p.moment.artist}{p.moment.when ? `, ${p.moment.when}` : ''}</div>
          </div>
        )}
      </motion.div>
    </Frame>
  )
}

/** Buttons by position: the first opens the clips feed ("Vezi clipurile tale"), the second closes. */
function OutroCard({ card, onHighlights, onClose }: CardProps) {
  const p = card.props
  const [first, second] = (p.buttons ?? []) as string[]
  return (
    <Frame card={card} className="justify-between">
      <div className="mt-16" style={{ containerType: 'inline-size' }}>
        <Words text={p.title ?? ''} step={0.1} style={{ ...display, fontSize: fitTitle(p.title ?? '', 50), display: 'block' }} />
        {p.line && <motion.p className="m-0 mt-6 text-[17px] leading-snug" style={{ color: 'var(--text-sub)' }}
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.8, duration: 0.25 }}>{p.line}</motion.p>}
      </div>
      <div className="flex flex-col gap-3">
        {first && <Button onClick={onHighlights}>{first}</Button>}
        {second && <Button variant="outline" onClick={onClose}>{second}</Button>}
      </div>
    </Frame>
  )
}

/** Card registry: payload `type` → component. Unknown types are skipped by the player. */
export const CARDS: Record<string, ComponentType<CardProps>> = {
  intro: IntroCard, tease: TeaseCard, big_number: BigNumberCard, moment: MomentCard, persona: PersonaCard, reveal: RevealCard, summary: SummaryCard, outro: OutroCard,
}
