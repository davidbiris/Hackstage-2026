# UI spec for Perfect Schedule (attendee app)

Generic festival app look (see Tokens). Copy and tone stay as below.
All UI copy is **Romanian**, in a friendly festival-app tone ("Cumpără bilet", "Explorează evenimente").

## Tokens (theme from `schedule/contracts/festival.json`)

Our features are connectors inside a host festival app, so the look is configurable. Every colour lives in `schedule/contracts/festival.json` under `theme` and is set as a CSS custom property at startup (`web/src/theme.ts`); `web/src/styles/tokens.css` holds only radii, spacing and fonts. No logos, brand marks or artwork. The values below are the default theme.

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#07090D` | Page background (near-black, blue tint) |
| `--surface` | `#15171C` | Cards, search field, inactive chips |
| `--surface-2` | `#1F2126` | Raised: neutral pills, toasts |
| `--border` | `#2A2D33` | 1px borders, dividers |
| `--accent` | `#76F94C` | Neon green: primary buttons, active chip/segment, active nav icon, key headline words |
| `--accent-text` | `#76F94C` | Green inline text and links, first word of headings |
| `--accent-2` | `#D63AF0` | Magenta: dates, stage names, highlight text |
| `--accent-avatar` | `#3FAE27` | Avatar fill fallback |
| `--text` / `--text-2` / `--text-sub` | `#FFFFFF` / `#9A9DA3` / `#C8CBD2` | Primary, secondary, tracked subtitle text |
| `--green` on `--green-bg` | `#2DD4BF` on `#0E2A27` | Success status (teal, so it does not collide with the accent) |
| `--amber`, `--red` | `#F5C26B`, `#FF7A7A` | Warning, error (unchanged) |
| Radius | cards 20px, buttons 16px, chips 12px, pills 999px | |
| Spacing | page padding 20px, card padding 16px | |

Splash: plain `--bg`, festival name from `festival.json` (plain text) in Montserrat 900, green tagline, primary button. No artwork or logo.

## Typography

- Headings: **Montserrat 800/900**, UPPERCASE, letter-spacing ~0.04em (`.font-head`). Page title 36px 900 white; section titles 22-26px with the first word in green ("**COMING SOON**" pattern); card titles 20px.
- Small subtitle/location lines (`.sub`): Montserrat 700, uppercase, tracking ~0.25em, `#C8CBD2`, 11px.
- Body: **Inter** 15-17px, `--text-2` for meta lines. No uppercase in body text.

## Components

- **Primary button**: solid `#76F94C`, black text, Montserrat 900 uppercase, tracking ~0.14em, radius 16px, height 56px, glow `0 0 24px rgba(118,249,76,.45)`. Glow only on primary CTAs.
- **Secondary button**: fill `#0B0E0A`, 1.5px border `#2F6B22`, green Montserrat 900 uppercase text, radius 16px.
- **Bottom nav**: floating bar inset 16px from sides and bottom, `#232529`, 1px `#34373C`, radius 32px, height 68px. Five items, icon above a 12px Inter 500 mixed-case label. Active item sits in a `#0F1114` rounded pill (radius 26px) with a green icon and grey `#9A9DA3` label; inactive icons and labels are white. Scroll areas get 112px bottom padding when the nav is shown (`.phone.has-nav`); Sheet (z-50) covers the bar.
- **Chips / segmented / pills**: active = green fill, black text; inactive = surface fill, grey text, 1px border.
- **Cards**: surface fill, 1px border, radius 20px. Tinted card: green at 7% fill, 30% border.
- **Search field**: surface, radius 16px, grey placeholder.
- **Avatars**: generic silhouettes on green, magenta and cool-neutral gradients.
- **Desktop frame**: subtle green glow (`rgba(118,249,76,.07)`).

Icons: lucide-react.

## Our screens (only new features)

Bottom nav for our app (same pattern): **Acasă** (house), **Favorite** (heart), **Hartă** (map pin), **Prieteni** (users), **Profil** (user). Splash leads to Acasă.

Pictures are generic and generated locally (SVG): profile pictures are a person silhouette on a green/purple gradient, artist pictures are stage lights plus a silhouette; both deterministic per id.

1. **Acasă** – top bar: search field "Caută artist, scenă, prieten…", bordered square icon buttons (bell opens the nudge sheet, user opens Profil). Heading "**Ziua ta** azi". Cards: "Urmează" (next show, stage, time, walk minutes + meters), live nudge card (green left border, "Mută pauza →"), "Prietenii acum" (horizontal avatars + stage), "Lineup-ul s-a schimbat" card linking to Favorite → Lineup-ul meu.
2. **Favorite** – page title "Favorite" and a segmented control (active = green filled with black text, others text-only): **Toți artiștii** | **Lineup-ul meu** | **Lineup grup**.
   - *Toți artiștii*: search field, day and stage chips, artist rows (square picture ~96px; name 800; time and day lines with small gray icons, sentence case; stage name in green on the right; outlined pill "Adaugă în lineup +" that turns green "În lineup", no tick; square map-pin button opening Hartă focused on that stage). Adding shares state with the user's favorites.
   - *Lineup-ul meu*: vertical timeline of the day:
     - Show card: time range, artist, stage tag, crowd forecast pill (Liniștit / Moderat / Aglomerat).
     - **Walk segment between items (required)**: (Footprints icon) "6 min, 450 m până la {stage}".
     - Break card: "Pauză de masă" / "Pauză la bar" at a named POI, with queue wait.
     - Clash card: two favorites side by side, proposed split.
     - "Pleacă mai devreme" hint card (green left border).
     - Banner "Lineup-ul s-a schimbat · 2 modificări" with "Vezi ce s-a mutat".
   - *Lineup grup*: group selector chips (one per group) drive the grid and "Momente de grup"; empty state with "Creează grup"; columns per person, merged green blocks where the group is together, markers "Vă despărțiți 21:30" / "Vă reîntâlniți 23:00 la {stage}".
3. **Hartă** – SVG map drawn from the team's map data (`/api/map` walkways and grounds, POIs scaled from metres): stages and gates with icons, bars, food and toilets as coloured dots, other places faint, transport points left out. My position dot, friends as profile pictures at the stage their schedule puts them at. Tap a POI → bottom sheet: name, type, walk time + distance from me, crowd level and people now (from the crowd forecast). `?focus=<poi_id>` opens it focused on a POI.
4. **Prieteni** – same segmented control as Favorite: **Prieteni** | **Grupuri**.
   - *Prieteni*: rows (avatar, name, "acum la {stage} · Artist") with outlined pill "Lineup" (chevron icon) and a group pill: "Adaugă în grup" opens a sheet with toggle rows per group + "Grup nou"; once the friend is in groups the pill is green filled "În grup" / "În 2 grupuri" (no checkmark). "Lineup" opens a full-screen compare page `/friends/:id` ("Tu vs Mihai", back arrow): two columns on one time axis, shared concerts green, others dark, summary "Aveți 3 concerte în comun" + group pill. "Adaugă prieten" at the bottom opens a sheet with search and suggested demo users.
   - *Grupuri*: green "Creează grup" (sheet: name + pick friends), group cards (name, stacked member avatars, member count, gray chevron). Empty state: "Nu ai niciun grup. Creează unul ca să vedeți un lineup comun." Tap a card → `/friends/groups/:gid` (back button): editable name, members with "Scoate" (me first as "Tu"), "Adaugă membri", green "Vezi lineup grup" (→ `/favorite?tab=group&group=:gid`), and a red outlined "Șterge grupul" with a confirm sheet. Groups live in app state per demo user (Ana: "Gașca" and "Colegii").
5. **Nudge** – alert bottom sheet from Live ops: "{bar} e aglomerat · {other bar} e la 3 min, coadă 2 min" with green pill "Mută pauza"; names resolved from the map.
6. **Profil** – profile card in the host app's style; section "Utilizator demo" with a user switcher (4 demo users) instead of sign-in.

## Connector rule

Every screen also renders at `/embed/<screen>?user=<id>` (screens: `home`, `favorite` with `?tab=all|mine|group` (+ `&group=<gid>`), `map` with optional `?focus=`, `friends` with `?tab=friends|groups`, `friends/<id>` compare view, `friends/groups/<gid>` group detail, `profile`, `nudge`) with no bottom nav and no page chrome, so the host festival's native app can open it in a WebView.

**Copy rule:** no "→" arrow characters in copy; links are green bold text, list affordances use the gray chevron icon.
