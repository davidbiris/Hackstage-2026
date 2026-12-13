# Nibiru 2026 lineup data

| File | What it is |
| --- | --- |
| `nibiru_2026_lineup_sources.json` | The real 2026 lineup by festival and venue, with source links. Hand-entered from the announcements. |
| `spotify_raw.json` | Spotify artist pages as read in a browser on the date in its header: matched artist, monthly listeners, followers, top 5 cities. |
| `build_lineup.py` | Builds the two files below from the two above. |
| `artists.json` | One row per artist: genre, venue, Spotify numbers, Romanian listeners. |
| `nibiru_day.json` | The demo day: a GALAXIA night with real artists. **Set times are invented**, since no per-day running order was published, and some acts play a different stage than announced (see "Nibiru Arena" below). |

## Demo additions

NUSHA, A$AP Rocky, Playboi Carti, Future and Ian & Azteca are **not** in the announced 2026 lineup. They were added (`DEMO_ARTISTS` and `DEMO_SLOTS` in `build_lineup.py`) because the highlight clipper (`crowd-analysis/`) has footage of their sets for the attendee-app demo. They carry `demo_addition: true` in both outputs and take slot-18 to slot-22, after the existing ones, so existing slot ids never change.

Ian & Azteca is one joint set and one row in `artists.json`. Spotify has no page for the duo, so its numbers are Ian's page, the larger of the two; Azteca's page is kept next to it in `spotify_raw.json` for reference.

## Nibiru Arena (lineup_version 3)

Nibiru Arena (stage-A) is the stage Live ops counts with cameras, so it holds the seven acts with clipper footage:

| Slot | Artist | Time |
| --- | --- | --- |
| slot-12 | Babasha | 19:00–19:45 |
| slot-22 | Ian & Azteca | 20:00–20:50 |
| slot-04 | INNA | 21:05–22:00 |
| slot-21 | Future | 22:15–23:15 |
| slot-20 | NUSHA | 23:30–00:30 |
| slot-18 | A$AP Rocky | 00:45–01:45 |
| slot-19 | Playboi Carti | 02:00–03:00 |

NUSHA, A$AP Rocky and Playboi Carti keep the times of the camera-counted sets (`anomaly-detection/cameras.json`). The acts announced for the Arena that night (DJ Faby, DJ Asto, Clean Bandit, Ozuna, HUGEL) play the other stages, in the gaps of their running orders. Every slot that moved carries `lineup_version: 3`; the rest keep 1 (first running order) or 2 (demo additions).

## Romanian listeners

Spotify does not publish listeners by country. It only shows an artist's top 5 cities.

- **`top_cities`:** at least one Romanian city is in the top 5. `ro_listeners` is the sum of those Romanian cities, which undercounts smaller towns. This applies to most local acts.
- **`estimate`:** no Romanian city is in the top 5. For international acts it is 0.6% of global listeners; for INNA, a Romanian act whose top cities are all abroad, 4%. Either way it is capped at twice the 5th city's count, because Bucharest is below that city and makes up about half of the Romanian big-city total.
- **`guess (not on Spotify)`:** stand-up comedians at The Fool, set to modest values.

Treat `ro_listeners` as a popularity index for Romania, not a head count.

## Genres

Each artist takes the genre of the festival they were booked for, with a few overrides where the act's sound differs (for example Holograf at the Berăria is `ro_rock`). See `BLOCK_GENRE` and `GENRE_OVERRIDE` in `build_lineup.py`.
