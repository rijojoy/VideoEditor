import {
  Clapperboard,
  FolderOpen,
  House,
  PanelLeftClose,
  PanelLeftOpen,
  Settings
} from 'lucide-react'
import { NavLink } from 'react-router-dom'

import { useUiStore } from '../store/ui-store'

const navigationItems = [
  { label: 'Home', path: '/', icon: House, end: true },
  { label: 'Projects', path: '/projects', icon: FolderOpen, end: false },
  { label: 'Settings', path: '/settings', icon: Settings, end: false },
  { label: 'Editor', path: '/editor', icon: Clapperboard, end: false }
] as const

export function Sidebar() {
  const isCollapsed = useUiStore((state) => state.isSidebarCollapsed)
  const toggleSidebar = useUiStore((state) => state.toggleSidebar)

  return (
    <aside
      aria-label="Application navigation"
      className={`flex h-screen shrink-0 flex-col border-r border-border bg-surface transition-[width] ${
        isCollapsed ? 'w-20' : 'w-64'
      }`}
    >
      <div className="flex h-20 items-center border-b border-border px-5">
        <Clapperboard aria-hidden="true" className="size-8 shrink-0 text-accent" />
        {!isCollapsed && (
          <span className="ml-3 truncate text-sm font-semibold tracking-wide text-text">
            Subtitle Editor
          </span>
        )}
      </div>

      <nav aria-label="Primary" className="flex-1 p-3">
        <ul className="space-y-1">
          {navigationItems.map(({ end, icon: Icon, label, path }) => (
            <li key={path}>
              <NavLink
                aria-label={label}
                end={end}
                title={isCollapsed ? label : undefined}
                to={path}
                className={({ isActive }) =>
                  `flex min-h-11 items-center rounded-lg px-3 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-accent text-background'
                      : 'text-text-muted hover:bg-surface-raised hover:text-text'
                  } ${isCollapsed ? 'justify-center' : 'gap-3'}`
                }
              >
                <Icon aria-hidden="true" className="size-5 shrink-0" />
                {!isCollapsed && <span>{label}</span>}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="border-t border-border p-3">
        <button
          type="button"
          aria-label={isCollapsed ? 'Expand navigation' : 'Collapse navigation'}
          className={`flex min-h-11 w-full items-center rounded-lg px-3 text-sm font-medium text-text-muted transition-colors hover:bg-surface-raised hover:text-text ${
            isCollapsed ? 'justify-center' : 'gap-3'
          }`}
          onClick={toggleSidebar}
        >
          {isCollapsed ? (
            <PanelLeftOpen aria-hidden="true" className="size-5 shrink-0" />
          ) : (
            <>
              <PanelLeftClose aria-hidden="true" className="size-5 shrink-0" />
              <span>Collapse</span>
            </>
          )}
        </button>
      </div>
    </aside>
  )
}
