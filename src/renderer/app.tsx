import { Navigate, Route, Routes } from 'react-router-dom'

import { AppShell } from './components/app-shell'
import { EditorPage } from './pages/editor-page'
import { HomePage } from './pages/home-page'
import { ProjectsPage } from './pages/projects-page'
import { SettingsPage } from './pages/settings-page'

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="projects" element={<ProjectsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="editor" element={<EditorPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
