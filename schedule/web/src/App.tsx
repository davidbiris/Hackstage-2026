import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import BottomNav from './components/BottomNav'
import NudgeBody from './components/NudgeBody'
import Sheet from './components/Sheet'
import { Toasts } from './components/ui'
import { AppProvider, useApp, useGo } from './state/AppContext'
import { LiveClockProvider } from './state/LiveClock'
import { LiveFeedProvider } from './state/LiveFeed'
import Favorite from './screens/Favorite'
import Home from './screens/Home'
import MapScreen from './screens/MapScreen'
import Friends, { Compare, GroupDetail } from './screens/Friends'
import Profile from './screens/Profile'
import Splash from './screens/Splash'
import Nudge from './screens/Nudge'
import Tonight from './screens/Tonight'
import Highlights from './screens/Highlights'
import Creators from './screens/Creators'
import StoryPlayer from './wrapped/StoryPlayer'
import AdminLayout from './admin/AdminLayout'
import Overview from './admin/tabs/Overview'
import LiveOps from './admin/tabs/LiveOps'
import Lineup from './admin/tabs/Lineup'
import Audience from './admin/tabs/Audience'
import Settings from './admin/tabs/Settings'

const SCREENS: Record<string, () => ReactNode> = {
  home: () => <Home />, favorite: () => <Favorite />, map: () => <MapScreen />, friends: () => <Friends />, profile: () => <Profile />, nudge: () => <Nudge />,
  wrapped: () => <StoryPlayer />, tonight: () => <Tonight />, highlights: () => <Highlights />,
}

function Phone({ nav = true, children }: { nav?: boolean; children: ReactNode }) {
  const { nudgeOpen, setNudgeOpen, toasts } = useApp()
  const { pathname } = useLocation()
  const go = useGo()
  return (
    <div className={`phone ${pathname.startsWith('/embed') ? 'embed' : ''} ${nav ? 'has-nav' : ''}`}>
      {children}
      {nav && <BottomNav />}
      <Toasts toasts={toasts} />
      <Sheet open={nudgeOpen && !pathname.endsWith('/nudge')} onClose={() => setNudgeOpen(false)}>
        <NudgeBody onDone={(to) => { setNudgeOpen(false); if (to && !pathname.startsWith('/embed')) go(to.screen, to.query) }} />
      </Sheet>
    </div>
  )
}

function EmbedCompare({ detail }: { detail?: boolean }) {
  return <Phone nav={false}>{detail ? <GroupDetail /> : <Compare />}</Phone>
}

function Embed() {
  const { screen = '' } = useParams()
  const render = SCREENS[screen]
  return <Phone nav={false}>{render ? render() : <Navigate to="/embed/home" replace />}</Phone>
}

export default function App() {
  // One festival clock for the attendee screens and the organizer dashboard.
  return (
    <LiveClockProvider>
    <AppProvider>
    <LiveFeedProvider>
      <Routes>
        <Route path="/" element={<Phone nav={false}><Splash /></Phone>} />
        {['home', 'favorite', 'map', 'friends', 'profile'].map((s) => (
          <Route key={s} path={`/${s}`} element={<Phone>{SCREENS[s]()}</Phone>} />
        ))}
        {['wrapped', 'tonight', 'highlights'].map((s) => (
          <Route key={s} path={`/${s}`} element={<Phone nav={false}>{SCREENS[s]()}</Phone>} />
        ))}
        {/* Organizer screens: full width, outside the phone frame. */}
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Overview />} />
          <Route path="live" element={<LiveOps />} />
          <Route path="lineup" element={<Lineup />} />
          <Route path="creators" element={<Creators inLayout />} />
          <Route path="public" element={<Audience />} />
          <Route path="setari" element={<Settings />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
        <Route path="/ops/creators" element={<Creators />} />
        <Route path="/embed/ops/creators" element={<Creators />} />
        <Route path="/friends/:id" element={<Phone nav={false}><Compare /></Phone>} />
        <Route path="/friends/groups/:gid" element={<Phone nav={false}><GroupDetail /></Phone>} />
        <Route path="/embed/friends/groups/:gid" element={<EmbedCompare detail />} />
        <Route path="/embed/friends/:id" element={<EmbedCompare />} />
        <Route path="/embed/:screen" element={<Embed />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </LiveFeedProvider>
    </AppProvider>
    </LiveClockProvider>
  )
}
