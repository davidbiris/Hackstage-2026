# Hackstage plan: 3 workstreams and how they link

Dec 12, 2026 · @Marius

## One product, three screens

We build one festival platform on the Nibiru 2026 map, with three screens that feed each other: a live operations dashboard, a lineup simulator, and an attendee schedule app. Each person owns one screen end to end, and all three read and write the same small set of data shapes, so nobody waits on anybody.

| Owner | Screen | User | Core output |
| --- | --- | --- | --- |
| Marius | Live ops: people counting and anomaly alerts | Organizer, during the festival | Observed crowd per POI and alerts with a suggested action |
| David | Lineup simulator: crowd forecast, artist swap, AI lineup | Organizer, before the festival | Forecast crowd per POI for any lineup |
| Iarina | Perfect Schedule: personal and group schedule, friends and where they are | Attendee | Favorites per user and a schedule with breaks |

The pitch in one sentence: the organizer plans the lineup with a forecast, runs the festival against that forecast, and every attendee's schedule reacts to both.

## How the parts link

&#91;embedded content: data links between the three parts · 5 arrows\]

Each arrow is a data flow listed in the table below. All three parts also share the POI list from the Nibiru map, the lineup and one festival clock.

## The six links

Six data flows turn three demos into one product. The forecast is the hub: Perfect Schedule's favorites feed it, and Live ops uses it as the "expected" line.

| From | To | What flows | Why it matters |
| --- | --- | --- | --- |
| Perfect Schedule | Lineup simulator | Favorite count per artist, and how many users favorited both of any two artists | The demand signal for the forecast. The pair overlap measures "similar fanbase" directly, so clashes are counted, not guessed from genre. |
| Lineup simulator | Live ops | Forecast count per POI every 5 minutes | The expected baseline. An alert means "observed is far from forecast", so a full stage at headliner time stays quiet and an unexpected surge does not. |
| Lineup simulator | Perfect Schedule | The lineup, its version, and forecast crowd per slot | When the organizer swaps artists, every schedule regenerates. Crowd forecast drives "leave early for this show" hints. |
| Live ops | Perfect Schedule | Live count and queue wait per bar, food stand and toilet | Breaks are placed at the quietest nearby POI. |
| Live ops | Perfect Schedule | Alerts with a redirect action | The organizer action "advertise other bars" becomes a nudge on the phones of attendees near the slow bar. This closes the loop from detection to action. |
| Live ops | Lineup simulator | Observed counts and gate entries, including tickets sold at the gate | Rescales the forecast for the rest of the day. Stretch goal. |

## Shared contract, agreed in the first hour

All three parts read and write the same seven JSON shapes. Fixture files for each shape are committed before any feature code, so each person builds against fixtures and later swaps the file for the live endpoint.

| Shape | Fields | Written by | Read by |
| --- | --- | --- | --- |
| poi | id, type (gate, stage, bar, food, toilet, experience), name, x, y, capacity | David, from the Nibiru map | All |
| walk\_time | from\_poi, to\_poi, minutes | David | Simulator, Schedule, Live ops (redirects) |
| artist | id, name, genre, popularity | David | All |
| slot | id, artist\_id, stage\_id, start, end, lineup\_version | David | All |
| crowd\_point | poi\_id, ts, count, inflow, outflow, kind (observed or forecast), lineup\_version | Marius (observed), David (forecast) | All |
| alert | id, ts, poi\_id, type, severity (info, warning, critical), message, action, redirect\_poi\_id | Marius | Dashboard, Schedule |
| favorites | user\_id, artist\_ids. Aggregate: artist\_id, count. Pairs: artist\_a, artist\_b, count | Iarina | Simulator |

Four rules keep the parts compatible:

- **One festival clock.** Every timestamp is festival time on one simulated day, in 5-minute steps. Live ops serves the current time, and all three screens follow it during the demo.
- **POI ids come from the Nibiru map.** Stages A (Nibiru Arena), B (Nibiru Central Stage), C (Berăria Nibiru) and D (The Fool), the two "Acces rapid" gates, and a handful of bars, food stands and toilets. About 15 POIs are enough.
- **Each owner has a namespace:** `/live`, `/forecast`, `/me`. This works as one backend with three router files or as three small services.
- **A contract change is said out loud** to the other two before it is merged.

Suggested repo layout:

```
hackstage/
  contracts/   JSON schemas and fixtures (shared)
  data/        POIs, walk times, lineup, artists
  live/        Marius
  forecast/    David
  schedule/    Iarina
  web/         one frontend, three routes: /ops /planner /me
```

## Marius: Live ops

Live ops shows the observed crowd at every POI and raises an alert when it departs from the forecast. The alert loop comes before real camera counting in the build order, because the other two parts depend on the alert loop.

1. **Replay service and festival clock.** Emit an observed crowd\_point for every POI every 5 minutes from a scripted day. Start from the forecast fixture plus noise, so data exists in the first hour.
2. **Scenario injector.** Three scripted incidents that trigger the demo: gate inflow well above forecast, one bar serving much slower than the others, a sudden surge at a stage.
3. **Anomaly detector.** Three checks per POI: observed minus forecast as a rolling robust z-score, occupancy against capacity, and for bars and toilets the serving rate against the median of their peers. Severity comes from size and duration.
4. **Playbook.** Each alert type maps to a suggested action: open more gates, send cleaning, redirect to the nearest quiet bar (picked with walk\_time).
5. **Dashboard.** The Nibiru map with POIs coloured by occupancy, an observed-versus-forecast line per POI, and an alert feed sorted by severity.
6. **Real camera counting on one clip.** Person detection with a line-crossing counter on one video of a gate or a bar queue, feeding that POI's inflow and outflow. Every other POI stays on replay.
7. **Derived rates.** Bar serving rate, bar drop rate (people leaving the queue unserved), toilet exit rate, and queue wait as queue length divided by serving rate.

Stretch: count at the parking, the bus stop and Costinești station, which sit upstream of the gates on the map, to warn about gate inflow before the queue forms.

## David: Lineup simulator

The simulator answers one question: for a given lineup, how many people are at each POI every 5 minutes. A crude version ships in the first two hours, because Live ops and Perfect Schedule both read its output.

1. **World data.** POIs with coordinates from the map, walk times from distances, a fictional all-Romanian lineup on stages A to D, and the artist table with genre and popularity.
2. **Forecast v0.** At each time step, split the on-site attendance across stages by artist weight (popularity plus favorite count), with a fixed share for bars, food and toilets. Publish it as forecast crowd\_points.
3. **Forecast v1 from the Pukkelpop data.** Fit the stage-share model on the real lineup (genre, popularity, time of day, stage, competing acts). Add flows between shows, so bars, food stands and toilets on the walking route fill up when a show ends.
4. **Swap view ("rocadă").** Pick two slots, swap their stage or time, and compare before and after: peak crowd per POI, POIs over capacity, fan clashes.
5. **Lineup score.** Overcrowding plus fan clashes. A clash is a user who favorited two artists that play at the same time, or back to back on stages too far apart to walk. Genre similarity is the fallback where favorites are thin.
6. **AI lineup suggestion.** A search over swaps that uses the simulator as the cost function and keeps the swaps that lower the score. Show the top three swaps with the reason for each.

Stretch: scrape one public popularity number per artist, and rescale the forecast with gate ticket sales.

## Iarina: Perfect Schedule

Perfect Schedule turns a user's favorites into a walkable day plan. It is the only part that produces attendee data, so favorites must exist in the first hour.

1. **Seed users and favorites.** Generate a few hundred synthetic users whose favorites follow artist popularity and genre taste, plus three or four hand-made demo users. Publish the aggregate and pair counts right away for the simulator.
2. **Favorites screen.** The lineup as a grid, tap to favorite.
3. **Scheduler.** Pick the best set of favorited slots, with walk\_time between stages as the gap. When two favorites clash, show both and propose a split.
4. **Breaks.** Put a meal break and bar breaks in the largest gaps. Choose the POI by walk time and forecast crowd first, by live queue once Live ops is connected.
5. **Friends, shared lineups and group schedule.** Users add each other as friends and see each other's lineups. During the festival each friend shows on the map at the stage of the artist their schedule has them at, not at a live GPS position. A user switcher stands in for sign-in. The group schedule covers the most favorites across the group and marks where the group splits and where it meets again.
6. **Reactivity.** Regenerate when lineup\_version changes and show what moved. Show redirect nudges from Live ops alerts.

Stretch: "leave early" hints from the forecast, and a one-line summary of the day written by an LLM.

## Phases and checkpoints

The work runs in six phases, with two fixed integration points where all three stop and connect. The phases are in order, not clock times: the hackathon end time sets the hours.

| Phase | Share of time | Mode | Done when |
| --- | --- | --- | --- |
| 1. Kickoff | First hour | Together | Contract shapes agreed, fixtures committed, stack chosen, POI list fixed from the map |
| 2. Build on fixtures | About a third | Solo | Each screen works alone on fixture data. Forecast v0 and the favorites aggregate are served for real. |
| 3. Integration 1 | Short | Together | Live ops reads the real forecast, the simulator reads real favorites, Perfect Schedule reads the real lineup |
| 4. Build depth | About a third | Solo | Anomaly detector and playbook. Pukkelpop-fitted forecast and swap view. Scheduler with breaks and group plan. |
| 5. Integration 2 | Short | Together | Alerts reach the attendee app, live queues place breaks, a swap regenerates schedules, one clock drives all three screens |
| 6. Freeze and rehearse | Last fifth | Together | The demo script runs twice without code changes, and a backup recording exists |

The one hard dependency is forecast v0. If it slips, Live ops has no baseline and Perfect Schedule has no crowd data, so it ships crude and early.

## Demo story

The demo is one story told across the three screens, and every step uses data produced by another person's part.

1. **Planner.** The organizer opens the Romanian lineup. The forecast shows one stage over capacity in the evening and a count of fans who must miss a favorite.
2. **Swap.** The organizer swaps two artists, or accepts the AI suggestion. The peak drops, the clash count drops, and the load on the bars near each stage shifts.
3. **Attendee phone.** A demo user's schedule updates itself to the new times, then shows a friend's lineup, where that friend is now, and the group plan.
4. **Festival day.** The clock starts. Live ops shows observed crowd tracking the forecast.
5. **Gates.** Inflow runs above forecast. Live ops raises "open more gates" before the queue forms.
6. **Slow bar.** One bar serves slower than its peers. Live ops alerts, the attendee's phone gets a nudge, and their break moves to a quieter bar.

## Suggestions, scope cuts and open decisions

Additions to the original notes:

- **Forecast as the anomaly baseline.** Comparing observed to forecast, not to a fixed threshold, is what makes the alerts smart and ties parts one and two together.
- **Count upstream of the gates.** The parking, the bus stop and Costinești station are on the map before the entrances. Counts there give the lead time to open gates before the queue forms.
- **Fan overlap from favorites.** "Similar fanbase" is measured as users who favorited both artists, with genre as the fallback.
- **Fan clashes as an organizer metric.** The number of fans who must miss a favorite is a second score for a lineup, next to crowding.
- **Queue wait as one shared number.** Queue length divided by serving rate, shown on the dashboard and in the attendee app.
- **Pitch lines.** Perfect Schedule is the reason attendees add favorites, and favorites are the data the forecast needs. Cameras produce counts only, with no faces or identities stored.

Scope cuts that protect the demo:

- No sign-in: a user switcher stands in for accounts, and adding friends works between the seeded users. Friend locations come from schedules, not from live GPS.
- One real camera clip. Every other POI runs on replay.
- The AI lineup is a search over swaps with the simulator, not a second model.
- One festival day, four stages, about 15 POIs.
- Popularity is one number per artist, scraped or typed by hand.

Open decisions for the kickoff:

- [ ] Hackathon end time, to turn the phases into clock times
- [ ] Stack, and one backend with three routers or three small services
- [ ] What the Pukkelpop dataset holds: per-person movements or per-zone counts. This decides the shape of forecast v1.
- [ ] Whether a video clip exists for the camera counting demo
- [ ] Who owns the shared `contracts/` and `web/` shell
