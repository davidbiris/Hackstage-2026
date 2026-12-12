// The dashboard reads the app-wide festival clock (state/LiveClock.tsx, mounted once in App.tsx):
// Marius's GET /live/clock every 2 s, FESTIVAL_NOW when /live is unreachable.
export { useLiveClock as useAdminClock, type LiveClockState as AdminClock } from '../state/LiveClock'
