import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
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
import './aureon/aureon-ui.css'
import './styles/theme.css'

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 5000, retry: 1, refetchOnWindowFocus: false } } })

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <BrowserRouter>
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
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  </React.StrictMode>,
)
