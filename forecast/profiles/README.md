# Simulated attendee profiles

Every tracked device in the Pukkelpop 2012 logs becomes one Nibiru 2026 attendee. The device supplies real movement; the profile adds who the person is and what they came to see.

```
python data/lineup/build_lineup.py          # artists.json + nibiru_day.json
python forecast/profiles/build_profiles.py  # profiles.jsonl + profiles_summary.json
```

## What is real and what is simulated

| Field | Source |
| --- | --- |
| `pukkelpop.device_id`, `day`, `first_seen`, `last_seen`, `stage_stops`, `stage_loyalty`, `big_stage_share` | **Real:** the device's own Wi-Fi trace (entry records only; see `forecast/pukkelpop/README.md`) |
| `arrive`, `leave` | **Real timing, rescaled:** the device's first and last detection, mapped from the Pukkelpop day onto the Nibiru demo day by lining up the first set and the end of the last set |
| Artists, venues, Spotify listeners, top cities | **Real:** Nibiru 2026 lineup and Spotify artist pages (`data/lineup/artists.json`) |
| Set times on the demo day | **Invented.** No official per-day running order was published. |
| `taste` | **Simulated:** Dirichlet draw around how much Romania listens to each genre on the roster. Devices that spent most stops at Pukkelpop's two biggest stages lean towards the Arena's genres. |
| `favourite_artists` | **Simulated:** drawn from the whole 2026 roster, weighted by taste × Romanian listeners^0.7. More stage stops means more favourites. |
| `tickets` | **Simulated.** The Arena, Berăria and The Fool are ticketed; Center Stage on the promenade is free. About 42% hold an Arena ticket for the night (more for devices that stuck to Pukkelpop's big stages), and their taste is pulled towards the festival's genre. The odds of a Berăria or Fool ticket rise with taste for manele/party or comedy. |
| `chosen_lineup` | **Simulated.** Each set is scored as taste × Romanian listeners^0.35 × billing, ×3 for a favourite and ×4 at a venue the person paid for. The best sets are taken without overlaps. It always fits inside the real `arrive`–`leave` window, includes at least one set at every ticketed venue, and its size follows the device's real stage stops. |
| `group_size`, `origin`, `arrival_mode`, `gate`, `age_band`, `drinks_per_hour`, `meals`, `toilet_interval_min`, `walk_speed_mps`, `app_user` | **Simulated** from the shares in `ASSUMPTIONS` at the top of `build_profiles.py` |

## Checks (in `profiles_summary.json`)

- No chosen set falls outside the person's real presence window, and none overlap.
- The number of chosen sets tracks the device's real number of stage stops (correlation about 0.75).
- `demand_per_slot` gives how many profiles plan to see each set, over all three source days (about 11k profiles per day).

Not real: friend groups. Detecting devices that move together in the Pukkelpop logs links thousands of strangers through chance co-detections in crowds, so group size is simulated.

Change an assumption in `build_profiles.py` and rerun; the seed is fixed, so runs are reproducible.
