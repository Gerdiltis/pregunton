import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import '@fontsource/instrument-serif/400.css'
import '@fontsource/instrument-serif/400-italic.css'
import '@fontsource-variable/instrument-sans'
import '@fontsource-variable/geist-mono'
import './styles.css'
import { Deco } from './components/pixel'
import { supabase } from './lib/supabase'
import Home from './pages/Home'
import Join from './pages/Join'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Editor from './pages/Editor'
import Present from './pages/Present'
import Results from './pages/Results'

function Admin() {
  const [session, setSession] = useState<Session | null>()
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return <p className="center muted">Cargando…</p>
  return session ? <Outlet /> : <Login />
}

createRoot(document.getElementById('root')!).render(<StrictMode><Deco /><HashRouter><Routes>
  <Route path="/" element={<Home />} />
  <Route path="/j/:code" element={<Join />} />
  <Route path="/admin" element={<Admin />}>
    <Route index element={<Dashboard />} />
    <Route path="editar/:id" element={<Editor />} />
    <Route path="presentar/:id" element={<Present />} />
    <Route path="resultados/:id" element={<Results />} />
  </Route>
  <Route path="*" element={<Navigate to="/" replace />} />
</Routes></HashRouter></StrictMode>)
