import { Heart, House, MapPin, User, Users } from 'lucide-react'
import { NavLink } from 'react-router-dom'

export const TABS = [
  { to: '/home', label: 'Acasă', Icon: House },
  { to: '/favorite', label: 'Favorite', Icon: Heart },
  { to: '/map', label: 'Hartă', Icon: MapPin },
  { to: '/friends', label: 'Prieteni', Icon: Users },
  { to: '/profile', label: 'Profil', Icon: User },
]

export default function BottomNav() {
  return (
    <nav className="absolute z-40 flex items-center gap-1 px-1.5" style={{ left: 16, right: 16, bottom: 16, height: 68, background: 'var(--nav-bg)', border: '1px solid var(--nav-border)', borderRadius: 32 }}>
      {TABS.map(({ to, label, Icon }) => (
        <NavLink key={to} to={to} aria-label={label} className="flex-1 min-w-0">
          {({ isActive }) => (
            <span className="flex flex-col items-center justify-center gap-0.5 w-full h-[54px] text-[12px] font-medium"
              style={{ borderRadius: 26, background: isActive ? 'var(--nav-active-bg)' : 'transparent', color: isActive ? 'var(--nav-active-text)' : 'var(--nav-text)' }}>
              <Icon size={22} strokeWidth={1.75} color={isActive ? 'var(--accent)' : 'var(--nav-text)'} fill={isActive ? 'var(--accent)' : 'var(--nav-text)'} fillOpacity={isActive ? 0.9 : 0.9} />
              {label}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
