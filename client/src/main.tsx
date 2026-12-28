import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import React, { useEffect, type ReactNode } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Gate, Layout } from './components/Layout'
import { ToastProvider } from './components/ui'
import { AgentHub } from './pages/AgentHub'
import { AlertQueue } from './pages/AlertQueue'
import { AlertWorkspace } from './pages/AlertWorkspace'
import { CalendarPage } from './pages/Calendar'
import { CaseList } from './pages/CaseList'
import { CaseWorkspace } from './pages/CaseWorkspace'
import { ConfigPage } from './pages/Config'
import { Dashboards } from './pages/Dashboards'
import { Home } from './pages/Home'
import { Outbox } from './pages/Outbox'
import { PostClosure } from './pages/PostClosure'
import { PreventionDesk } from './pages/PreventionDesk'
import { ProcessMap } from './pages/ProcessMap'
import { SearchPage } from './pages/Search'
import { Scenarios } from './pages/Scenarios'
import { WhoDoesWhat } from './pages/WhoDoesWhat'
import { EmployeeActivity } from './pages/EmployeeActivity'
import { Login } from './pages/Login'
import { useSession } from './api'
import './aureon/aureon-ui.css'
import './styles/theme.css'

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 5000, retry: 1, refetchOnWindowFocus: false } } })

/** Shows the sign-in page until this tab has a session. Signing out drops everything the last user loaded. */
function SignedIn({ children }: { children: ReactNode }) {
  const { session, reason } = useSession()
  const client = useQueryClient()
  const who = session ? `${session.u}|${session.by ?? ''}` : ''
  // Queries are keyed by user; drop what earlier users loaded (all of it after sign-out).
  const uid = session?.u ?? ''
  useEffect(() => { client.removeQueries({ predicate: (q) => q.queryKey[0] !== uid }) }, [who, uid, client])
  if (!session) return <Login reason={reason} />
  return <React.Fragment key={who}>{children}</React.Fragment>
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <BrowserRouter>
          <SignedIn>
          <Layout>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/process" element={<ProcessMap />} />
              <Route path="/alerts" element={<Gate section="alerts"><AlertQueue /></Gate>} />
              <Route path="/alerts/:id" element={<AlertWorkspace />} />
              <Route path="/prevention" element={<Gate section="prevention"><PreventionDesk /></Gate>} />
              <Route path="/cases" element={<Gate section="cases"><CaseList /></Gate>} />
              <Route path="/whistleblower" element={<Gate section="whistleblower"><CaseList whistleblower /></Gate>} />
              <Route path="/cases/:id" element={<CaseWorkspace />} />
              <Route path="/post-closure" element={<Gate section="postClosure"><PostClosure /></Gate>} />
              <Route path="/dashboards" element={<Gate section="dashboards"><Dashboards /></Gate>} />
              <Route path="/calendar" element={<CalendarPage />} />
              <Route path="/agents" element={<Gate section="agents"><AgentHub /></Gate>} />
              <Route path="/outbox" element={<Outbox />} />
              <Route path="/config" element={<Gate section="config"><ConfigPage /></Gate>} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/scenarios" element={<Gate section="scenarios"><Scenarios /></Gate>} />
              <Route path="/who-does-what" element={<WhoDoesWhat />} />
              <Route path="/admin/activity" element={<Gate section="activity"><EmployeeActivity /></Gate>} />
              <Route path="*" element={<div className="empty"><b>Page not found</b><span>Use the sidebar to open a screen.</span></div>} />
            </Routes>
          </Layout>
          </SignedIn>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  </React.StrictMode>,
)
