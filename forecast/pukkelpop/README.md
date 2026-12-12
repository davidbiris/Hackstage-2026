# Pukkelpop 2012: what the data can and can't tell us

`extract_behavior.py` reads the raw Wi-Fi detector logs in `data/pukkelpop/Raw` and writes `forecast/model/pukkelpop_behavior.json` and `plots/behavior.png`.

```
python forecast/pukkelpop/extract_behavior.py
```

## Problems with the raw data

- **Exit times are wrong.** Exit (`O`) lines are written in bulk dumps at the end of each detector scan round, every 10–50 minutes. 97–100% of exits at every working detector fall in a few dozen dumps per day, and 20–25% of the devices in a dump had already been seen entering another detector. An `O` timestamp says when the dump ran, not when the person left. This is what causes the saw pattern in occupancy over time. King & Bode used these times as departures, which is where their "presence conflicts" come from.
- **Detectors go silent before each dump.** No entries are recorded for 3–5 minutes before every dump.
- **Most ids say nothing about movement.** About 73% of device ids are heard once, at one detector. Only devices heard at least 3 times, at 2 or more detectors, are used here: about 10–12k per day.
- **Some detectors failed.** Day 2 has no Main and no food tent (Eettent), day 3 has no Castello, Club is silent on day 2 from about 15:30 to 21:00, and day 3's logs stop around 22:40.

## What this script uses

Only entry (`I`) lines, which are logged at their real time.

- **Stop:** an entry at a stage detector with no entry at any other detector in the next 5 minutes. Anything shorter is someone walking past.
- **Departure:** the device's next entry at another detector, minus the walking time there.
- **Move:** two stops in a row at different stages. There are about 59,000 over the three days.

## Results

| Measure | Result | Use it? |
| --- | --- | --- |
| Arriving at the festival | Heaviest from 2 h before the first set to 3 h after it, then tapering off. Median 2.3 h after the first set. | Yes |
| Leaving the festival | Builds through the evening and peaks 3–5 h before the last set ends, with a second wave at the close. Median 4.3 h before the end (days 1–2). | Yes |
| Stage stops per device | Mean 3.0 a day. This is a lower bound, since detectors only cover part of the site. | Yes |
| Choice: distance | −0.36 per 100 m. An extra 200 m roughly halves a stage's chance of being chosen. | Yes |
| Choice: stage size | +0.98 on log size, so choice is about proportional to how big a draw the stage is. | Yes |
| Arriving vs set start, leaving vs set end, schedule terms in the choice model | Flat. No shift of the schedule (tested from −3 h to +3 h) makes stage arrivals cluster around set starts. | No |

The schedule result does not mean set times don't matter. Detector range covers the walkways, and the silent minutes before each dump blur timing, so the logs just can't see the effect. The Nibiru simulation needs explicit assumptions for how people react to set times.
