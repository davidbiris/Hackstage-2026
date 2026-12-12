// Festival config (name, nights, stages, theme) from the shared contracts folder.
// Imported statically so the theme is in place before the first render, even with the API down.
// Named imports, so the bundle carries only these fields.
import { name, hashtag, nights, demo_night, theme } from '../../contracts/festival.json'

/** `nightIds`: the festival's night numbers (one today: David's night). */
export const FESTIVAL = { name, hashtag, nights: nights.length, nightIds: nights.map((n) => n.night), demoNight: demo_night }
export { theme }

const kebab = (k: string) => k.replace(/_/g, '-')

/** theme → [css var, value] pairs: nested keys and array indexes join with '-', e.g. nav.active_bg → --nav-active-bg, avatar.palette[0][1] → --avatar-palette-0-1. */
function flatten(v: unknown, name: string, out: [string, string][]) {
  if (typeof v === 'string') out.push([name, v])
  else if (Array.isArray(v)) v.forEach((x, i) => flatten(x, `${name}-${i}`, out))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) flatten(x, name ? `${name}-${kebab(k)}` : `--${kebab(k)}`, out)
  return out
}

export function applyTheme(t: unknown = theme) {
  const s = document.documentElement.style
  for (const [k, v] of flatten(t, '', [])) s.setProperty(k, v)
}

/** Avatar palette entries as CSS vars (count comes from the theme). */
export const avatarPalette = theme.avatar.palette.map((_, i) => [`var(--avatar-palette-${i}-0)`, `var(--avatar-palette-${i}-1)`] as const)
export const avatarSkin = theme.avatar.skin.map((_, i) => `var(--avatar-skin-${i})`)
