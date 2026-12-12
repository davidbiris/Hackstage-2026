# Deslop review of schedule/web

Kept on purpose (the host app's own language, the app lives inside it): black background, pink pill primary buttons, bottom nav active pill with uppercase label, heavy headings with a pink first word, outlined day chips (VIN/SÂM/DUM), ACTIV status pill, filled list icons and pink edit button on Profil.

Format: `file:line - tell - fix`. Line numbers are from before the edits.

## Fixed

- components/ui.tsx:4-8 - single-side pink accent bar on Card (nudge, lineup-changed, leave-early, compare summary, Home) - removed the `accent` prop. Alert-type cards (nudge, leave-early, lineup-changed) now use a full-surface pink tint plus a lucide icon (AlertTriangle, Clock, RefreshCw); the compare summary and other cards are plain.
- components/WalkSegment.tsx:5, screens/Home.tsx:45, screens/MapScreen.tsx:67 - emoji as icon (walking figure) - shared `Walk` component with the lucide Footprints icon; separator is a comma ("6 min, 450 m").
- screens/Favorite.tsx:65 - checkmark on "În lineup" - tick removed, state is the pink fill.
- screens/Favorite.tsx:57 - all-caps letter-spaced microtext on the artist time/day lines - sentence case, normal tracking, "Sâmbătă, 26 iunie".
- screens/Home.tsx:42, components/NudgeBody.tsx:15 - eyebrows "URMEAZĂ" and "ALERTĂ LIVE" - sentence case label / icon in the heading.
- components/ui.tsx:42, screens/Profile.tsx:18 - tracking-wider on chip sublabels and ACTIV - removed (ACTIV stays uppercase as in the host app).
- screens/Day.tsx:39,42,99, screens/Friends.tsx:104,266 - middle dots as filler separators - stacked on separate lines or comma between peer metadata.
- screens/Day.tsx:71-80 - nested card-in-card in the clash card (two surface-2 boxes inside a card) and an amber status pill - flattened to two columns with a divider, plain amber icon label.
- screens/Home.tsx:~60 - each friend wrapped in its own card inside a card-heavy page - plain avatar, name and stage in a scroll row.
- screens/Home.tsx:45 - stage as neutral pill next to walk time - pink text line, Walk below.
- screens/MapScreen.tsx:~30 - grid-line background pattern, blue location dot with glow, glow ring on focused POI - removed the grid (roads only), location dot is pink with a white border, focused POI gets a solid white border.
- components/ui.tsx:PALETTE - purple-heavy avatar and artist gradients plus teal/blue - shifted to pinks, peach, warm neutral, rose, one muted sage.
- mock/data.ts, screens - em dash and arrow characters in copy - none left; time ranges use an en dash everywhere. Day line copy reads "Lineup-ul s-a schimbat, 2 modificări".
- design/ui.md - spec lines still describing uppercase icons, tick and emoji walk segment updated.

## Checked and kept (Tier 2, carries meaning)

- Crowd pills (Liniștit / Moderat / Aglomerat): map to three distinct states.
- Chevrons on friend "Lineup" button, group cards, Home changes card and friend list: all navigate.
- Stage tag pill on the Lineup-ul meu show card: the host app's venue tag pattern.
- Segmented control and chips: The host app uses outlined chips; the segmented control is the requested Favorite pattern.
- Timeline dots: mark position on the time axis.

## Not changed / residual

- Padding is fairly uniform (16px cards, 20px page); acceptable for a mobile mock, could tighten Group grid vs. lists.
- Several full-width pink pill buttons per screen (Profil has two); the host app does the same but the second could be outlined.

## AI Slop Test

Told "AI made it", a reviewer would probably hesitate: the look is the host app's by design, and the generic tells (accent bars, emoji icons, uppercase eyebrows, glow, grid background, purple avatars, nested boxes, em dashes) are gone. What remains is recognizable only as the host app's system itself. Verdict: passes, with the residual uniform spacing noted above.
