# Crowd simulation

`simulate.py` plays one Nibiru night with one agent per attendee profile, then writes the crowd forecast and the tracks for the playback page.

```
python forecast/sim/simulate.py                  # Pukkelpop day 2 crowd, 40,000 people through the gates
python forecast/sim/simulate.py --day day1 --people 50000
```

Open `web/sim/index.html` (straight from disk, or through `python -m http.server`) to watch it. Space plays and pauses, the slider scrubs through the night, and hovering any place shows how many people are there at that moment.

## How an agent spends the night

1. **Arrives** at its real (rescaled) Pukkelpop arrival time, at the right spot outside: parking, bus, train, camping or Costinești town. It walks in through a gate along the walkway graph.
2. **Goes to each set in its chosen lineup,** arriving 0–20 minutes before the start and leaving in the last 10 minutes. These are assumptions: the Pukkelpop logs can't measure reactions to set times.
3. **Fills the gaps** with whichever need is due: toilets, a meal, a drink (at its own drinks-per-hour), or otherwise something to do: attractions, partner stands, shops, or Center Stage. Where to go is a weighted choice. Attractions are weighted by type and size, and walking distance costs −0.362 per 100 m, the value fitted on 59,000 Pukkelpop moves.
4. **Leaves** at its real leaving time, walking back out to where it came from.

Each agent stands for `people / agents` people, about 3.8 at the defaults. Places with an outline (stages, Hype Play, the amusement park) spread their visitors over the whole area; stands keep them within a few metres.

## Outputs

| File | What it is |
| --- | --- |
| `forecast/model/crowd_forecast.json` | `crowd_points` in the shared contract shape (`poi_id, ts, count, inflow, outflow, kind: forecast, lineup_version`), every 5 minutes, plus totals for people on site and people walking. **This is what Live ops and Perfect Schedule read.** |
| `forecast/sim/out/sim_day.js` | Agent tracks for the playback page, about 14 MB. Regenerated on every run. |

## What the default night shows

- About 30,000 people on site at the 22:30–23:00 peak.
- **Center Stage goes over capacity** (about 12,000 against 9,400) for Theo Rose, Carla's Dreams and Puya. It's free, so the whole promenade crowd can come.
- **The Berăria is far over capacity** for Tzancă Uraganu around 22:50: about 5,600 people against its 1,000 published seats. The simulation does not turn people away from a full venue, so read this as demand for the set, not as a crowd that would fit.
- **Toilets are the bottleneck.** The official map shows only 3 toilet blocks, so each gets 1,000–2,000 people at peak. Either the map leaves toilets out, or this is the first thing Live ops will flag.
- The Arena peaks at about 9,200 for INNA and Ozuna, a third of its published capacity of 30,000.

The set times are invented (see `data/lineup/nibiru_day.json`), so these peaks show how the model behaves, not a prediction of the real 18 July.
