import { Outlet } from 'react-router-dom'

import { Sidebar } from './sidebar'

export function AppShell() {
  return (
    <div className="flex h-screen min-h-[700px] min-w-[1024px] overflow-hidden bg-background text-text">
      <Sidebar />
      <main className="min-w-0 flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  )
}
