import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Logo } from '../components/ui'

export default function Login() {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError('')
    const f = new FormData(e.currentTarget)
    const { error } = await supabase.auth.signInWithPassword({ email: String(f.get('email')), password: String(f.get('password')) })
    setBusy(false)
    if (error) setError(error.code === 'invalid_credentials' ? 'El email o la contraseña no coinciden.' : 'No se ha podido entrar. Vuelve a intentarlo.')
  }
  return <main className="narrow"><Logo /><h1>Acceso del <i>profesor</i></h1>
    <form onSubmit={submit} className="stack">
      <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
      <label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>
      <p role="alert" className="error">{error}</p>
      <button className="btn primary big" disabled={busy}>Entrar</button>
    </form></main>
}
