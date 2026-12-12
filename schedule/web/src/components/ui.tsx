import type { CSSProperties, ReactNode } from 'react'
import { Heart, Search } from 'lucide-react'
import { avatarPalette, avatarSkin } from '../theme'

export function Card({ children, tint, className = '', style, onClick }: { children: ReactNode; tint?: boolean; className?: string; style?: CSSProperties; onClick?: () => void }) {
  return (
    <div onClick={onClick}
      className={`p-4 ${onClick ? 'cursor-pointer active:opacity-80' : ''} ${className}`}
      style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-card)', ...(tint ? { background: 'color-mix(in srgb, var(--accent) 7%, transparent)', borderColor: 'color-mix(in srgb, var(--accent) 30%, transparent)' } : {}), ...style }}>
      {children}
    </div>
  )
}

export function Pill({ children, tone = 'neutral', onClick, className = '' }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'green' | 'amber' | 'red'; onClick?: () => void; className?: string }) {
  const tones = {
    neutral: ['var(--surface-2)', 'var(--text)'], accent: ['var(--accent)', 'var(--on-accent)'], green: ['var(--green-bg)', 'var(--green)'],
    amber: ['var(--amber-bg)', 'var(--amber)'], red: ['var(--red-bg)', 'var(--red)'],
  }[tone]
  return (
    <span onClick={onClick} className={`inline-flex items-center gap-1 px-3 py-1 text-[13px] font-semibold whitespace-nowrap ${className}`}
      style={{ background: tones[0], color: tones[1], borderRadius: 'var(--r-pill)', cursor: onClick ? 'pointer' : undefined }}>
      {children}
    </span>
  )
}

export function Button({ children, onClick, variant = 'primary', className = '' }: { children: ReactNode; onClick?: () => void; variant?: 'primary' | 'outline'; className?: string }) {
  return (
    <button onClick={onClick} className={`font-head w-full h-[56px] text-[15px] active:opacity-80 ${variant === 'primary' ? 'btn-primary' : ''} ${className}`}
      style={variant === 'primary'
        ? { background: 'var(--accent)', color: 'var(--on-accent)', borderRadius: 16, fontWeight: 900, letterSpacing: '.14em' }
        : { background: 'var(--button-outline-bg)', color: 'var(--accent)', border: '1.5px solid var(--button-outline-border)', borderRadius: 16, fontWeight: 900, letterSpacing: '.14em' }}>
      {children}
    </button>
  )
}

export function Chip({ label, sub, active, onClick }: { label: string; sub?: string; active?: boolean; onClick?: () => void }) {
  return (
    <button onClick={onClick} className="shrink-0 px-4 py-2 text-center active:opacity-80"
      style={{ borderRadius: 'var(--r-chip)', border: active ? '1px solid var(--accent)' : '1px solid var(--border)', background: active ? 'var(--accent)' : 'var(--surface)', color: active ? 'var(--on-accent)' : 'var(--text-2)' }}>
      <div className="text-[14px] font-bold">{label}</div>
      {sub && <div className="text-[12px]" style={{ opacity: active ? 0.75 : 0.6 }}>{sub}</div>}
    </button>
  )
}

const hash = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
const PALETTE = avatarPalette

/** Generic deterministic profile picture: hue pair, hair, shoulders and background pattern vary per id. */
export function Avatar({ id, size = 40, ring }: { id: string; size?: number; ring?: boolean }) {
  const h = hash(id), [c1, c2] = PALETTE[h % PALETTE.length], gid = `av${h}`
  const hair = (h >>> 3) % 4, sh = 10 + ((h >>> 5) % 3) * 5, pat = (h >>> 7) % 3, skin = avatarSkin[(h >>> 9) % avatarSkin.length]
  const headY = 36 + ((h >>> 11) % 3) * 2
  return (
    <svg width={size} height={size} viewBox="0 0 80 80" className="shrink-0" style={{ borderRadius: '50%', boxShadow: ring ? '0 0 0 2px var(--bg)' : undefined }}>
      <defs><linearGradient id={gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0" style={{ stopColor: c1 }} /><stop offset="1" style={{ stopColor: c2 }} /></linearGradient></defs>
      <rect width="80" height="80" fill={`url(#${gid})`} />
      {pat === 0 && <circle cx="62" cy="18" r="16" style={{ fill: 'var(--avatar-pattern)' }} opacity=".18" />}
      {pat === 1 && <path d="M0 20 L60 0 L80 0 L80 12 L0 40Z" style={{ fill: 'var(--avatar-pattern)' }} opacity=".15" />}
      {pat === 2 && [0, 1, 2, 3].map((i) => <circle key={i} cx={14 + i * 18} cy={12 + (i % 2) * 8} r="3" style={{ fill: 'var(--avatar-pattern)' }} opacity=".3" />)}
      <path d={`M${14 - sh / 3} 82 C${14 - sh / 3} ${headY + 22} 26 ${headY + 15} 40 ${headY + 15} C54 ${headY + 15} ${66 + sh / 3} ${headY + 22} ${66 + sh / 3} 82 Z`} style={{ fill: skin }} />
      {hair === 1 && <path d={`M22 ${headY + 20} C14 ${headY - 20} 66 ${headY - 20} 58 ${headY + 20} L52 ${headY + 4} L28 ${headY + 4}Z`} style={{ fill: 'var(--avatar-hair)' }} />}
      <circle cx="40" cy={headY} r="13" style={{ fill: skin }} />
      {hair === 0 && <path d={`M27 ${headY} A13 13 0 0 1 53 ${headY} Q40 ${headY - 8} 27 ${headY}Z`} style={{ fill: 'var(--avatar-hair)' }} />}
      {hair === 2 && <circle cx="40" cy={headY - 14} r="6" style={{ fill: 'var(--avatar-hair)' }} />}
      {hair === 3 && <path d={`M26 ${headY + 2} A14 14 0 0 1 54 ${headY + 2} L54 ${headY - 6} Q40 ${headY - 20} 26 ${headY - 6}Z`} style={{ fill: 'var(--avatar-hair)' }} />}
    </svg>
  )
}

/** Generic deterministic artist picture: hue and light-beam angles vary per artist. */
export function ArtistImage({ id, size = 96 }: { id: string; size?: number }) {
  const h = hash(id + 'x'), [c1, c2] = PALETTE[(h >>> 2) % PALETTE.length], gid = `ar${h}`
  const ang = ((h % 9) - 4) * 9, ang2 = (((h >>> 4) % 9) - 4) * 9
  const lx = 25 + (h % 50)
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className="shrink-0" style={{ borderRadius: 12 }}>
      <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: c2 }} /><stop offset="1" style={{ stopColor: 'var(--bg)' }} /></linearGradient></defs>
      <rect width="100" height="100" fill={`url(#${gid})`} />
      <polygon points="-8,0 8,0 24,100 -24,100" style={{ fill: c1 }} opacity=".35" transform={`translate(${lx} 0) rotate(${ang} 0 0)`} />
      <polygon points="-6,0 6,0 22,100 -22,100" style={{ fill: 'var(--avatar-pattern)' }} opacity=".14" transform={`translate(${100 - lx} 0) rotate(${ang2} 0 0)`} />
      <ellipse cx="50" cy="90" rx="46" ry="10" style={{ fill: c1 }} opacity=".45" />
      <circle cx="50" cy="46" r="11" style={{ fill: 'var(--avatar-silhouette)' }} opacity=".88" />
      <path d="M28 100 C28 70 38 60 50 60 C62 60 72 70 72 100 Z" style={{ fill: 'var(--avatar-silhouette)' }} opacity=".88" />
      {h % 3 === 0 && <path d="M70 58 L82 30" style={{ stroke: 'var(--avatar-silhouette)' }} strokeWidth="3" strokeLinecap="round" opacity=".88" />}
      {h % 3 === 1 && <path d="M38 36 Q50 28 62 36" style={{ stroke: 'var(--avatar-silhouette)' }} strokeWidth="4" fill="none" opacity=".88" />}
    </svg>
  )
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex p-1 mb-5" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-pill)' }}>
      {options.map((o) => (
        <button key={o.id} onClick={() => onChange(o.id)} className="flex-1 h-10 text-[13px] font-head"
          style={{ borderRadius: 'var(--r-pill)', background: value === o.id ? 'var(--accent)' : 'transparent', color: value === o.id ? 'var(--on-accent)' : 'var(--text-2)', fontWeight: 800, letterSpacing: '.02em', fontSize: 11.5, whiteSpace: 'nowrap' }}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function SearchField({ placeholder, value, onChange }: { placeholder: string; value?: string; onChange?: (v: string) => void }) {
  return (
    <label className="flex items-center gap-2 px-4 h-12 flex-1 min-w-0" style={{ background: 'var(--surface)', borderRadius: 16 }}>
      <Search size={18} color="var(--text-2)" />
      <input value={value ?? ''} onChange={(e) => onChange?.(e.target.value)} placeholder={placeholder} className="flex-1 min-w-0 bg-transparent outline-none text-[15px]" style={{ color: 'var(--text)' }} />
    </label>
  )
}

export function Heading({ lead, rest, size = 26 }: { lead?: string; rest?: string; size?: number }) {
  return <h2 className="font-head m-0" style={{ fontSize: size, lineHeight: 1.15 }}>{lead && <span style={{ color: 'var(--accent-text)' }}>{lead} </span>}{rest}</h2>
}

export function HeartButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button aria-label="Favorit" onClick={onClick} className="grid place-items-center active:scale-90 transition-transform"
      style={{ width: 40, height: 40, borderRadius: 12, border: '1px solid var(--border)', color: on ? 'var(--accent)' : 'var(--text-2)' }}>
      <Heart size={20} strokeWidth={1.75} fill={on ? 'var(--accent)' : 'none'} />
    </button>
  )
}

export function Screen({ title, embed, action, children }: { title: string; embed: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="scroll" style={{ padding: `${embed ? 16 : 56}px var(--page-x) 24px` }}>
      {!embed && (
        <div className="flex items-center justify-between mb-4">
          <h1 className="font-head m-0" style={{ fontSize: 36, fontWeight: 900 }}>{title}</h1>
          {action}
        </div>
      )}
      {embed && action && <div className="flex justify-end mb-3">{action}</div>}
      {children}
    </div>
  )
}

export function IconButton({ children, onClick, label }: { children: ReactNode; onClick?: () => void; label: string }) {
  return (
    <button aria-label={label} onClick={onClick} className="grid place-items-center active:opacity-70"
      style={{ width: 44, height: 44, borderRadius: 12, border: '1px solid var(--border)' }}>
      {children}
    </button>
  )
}

/** Loading / error placeholder for a query. Renders nothing when there is neither. */
export function StateBox({ loading, error, onRetry, loadingText = 'Se încarcă…' }: { loading?: boolean; error?: string; onRetry?: () => void; loadingText?: string }) {
  if (error) {
    return (
      <Card>
        <p className="m-0 mb-3" style={{ color: 'var(--text-2)' }}>{error}</p>
        {onRetry && <Button variant="outline" onClick={onRetry}>Reîncearcă</Button>}
      </Card>
    )
  }
  if (loading) return <div className="py-8 text-center" style={{ color: 'var(--text-2)' }}>{loadingText}</div>
  return null
}

export function Toasts({ toasts }: { toasts: { id: number; text: string; tone: 'info' | 'error' }[] }) {
  if (!toasts.length) return null
  return (
    <div className="absolute left-0 right-0 z-[60] flex flex-col gap-2 pointer-events-none" style={{ top: 12, padding: '0 var(--page-x)' }} role="status">
      {toasts.map((t) => (
        <div key={t.id} className="px-4 py-3 text-[15px] font-semibold" style={{ background: 'var(--surface-2)', border: `1px solid ${t.tone === 'error' ? 'var(--red)' : 'color-mix(in srgb, var(--accent) 50%, transparent)'}`, borderRadius: 16, boxShadow: '0 8px 24px color-mix(in srgb, var(--shadow) 50%, transparent)', animation: 'fade .2s' }}>
          {t.text}
        </div>
      ))}
    </div>
  )
}

/** Compact two-or-more-option switch (no icons): the selected option is filled. */
export function Choice<T extends string | boolean>({ options, value, onChange, size = 'md' }: { options: { id: T; label: string }[]; value: T | null; onChange: (v: T) => void; size?: 'sm' | 'md' }) {
  const h = size === 'sm' ? 32 : 40
  return (
    <div className="inline-flex p-0.5" role="radiogroup" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--r-pill)' }}>
      {options.map((o) => {
        const on = o.id === value
        return (
          <button key={String(o.id)} role="radio" aria-checked={on} onClick={() => onChange(o.id)} className="px-3 font-semibold whitespace-nowrap"
            style={{ height: h, fontSize: size === 'sm' ? 13 : 14, borderRadius: 'var(--r-pill)', background: on ? 'var(--accent)' : 'transparent', color: on ? 'var(--on-accent)' : 'var(--text-2)' }}>
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
