import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { rpc, supabase } from '../lib/supabase'
import { Mix } from '../components/pixel'
import { Code, CopyLink, Dialog, formatCode, joinUrl, Logo, QR } from '../components/ui'

interface Row { id: string; name: string; join_code: string; slides: { count: number }[]; sessions: { phase: string }[] }

export default function Dashboard() {
  const go = useNavigate()
  const [rows, setRows] = useState<Row[]>(), [error, setError] = useState('')
  const [creating, setCreating] = useState(false), [sharing, setSharing] = useState<Row>(), [deleting, setDeleting] = useState<Row>()
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('presentations')
      .select('id,name,join_code,slides(count),sessions(phase)').order('updated_at', { ascending: false })
    if (error) setError('No se han podido cargar tus presentaciones. Recarga la página.')
    else setRows(data as Row[])
  }, [])
  useEffect(() => { void load() }, [load])

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = String(new FormData(e.currentTarget).get('name')).trim()
    if (!name) return
    try { go(`/admin/editar/${await rpc<string>('create_presentation', { p_name: name })}`) }
    catch (x) { setCreating(false); setError((x as Error).message) }
  }
  async function remove(r: Row) {
    const { error } = await supabase.from('presentations').delete().eq('id', r.id)
    setDeleting(undefined)
    if (error) setError('No se ha podido borrar. Vuelve a intentarlo.'); else void load()
  }

  return <main className="wide">
    <header className="row between"><Logo /><button className="btn quiet" onClick={() => void supabase.auth.signOut({ scope: 'local' })}>Salir</button></header>
    <div className="row between"><h1>Tus <Mix>presentaciones</Mix></h1><button className="btn primary" onClick={() => setCreating(true)}>Crear presentación</button></div>
    <p role="alert" className="error">{error}</p>
    {rows?.length === 0 && <div className="empty"><p>Aún no tienes ninguna. Crea la primera y añade un quiz o una encuesta.</p></div>}
    <ul className="list">{rows?.map(r => {
      const open = r.sessions.some(s => s.phase !== 'ended'), n = r.slides[0]?.count ?? 0
      return <li key={r.id}><div><h2>{r.name}{open && <b className="tag ok">En directo</b>}</h2>
        <p className="muted">{n} {n === 1 ? 'pregunta' : 'preguntas'} · Código {formatCode(r.join_code)}</p></div>
        <div className="row">
          <Link className="btn primary" to={`/admin/presentar/${r.id}`}>{open ? 'Continuar' : 'Presentar'}</Link>
          <Link className="btn" to={`/admin/editar/${r.id}`}>Editar</Link>
          <Link className="btn" to={`/admin/resultados/${r.id}`}>Resultados</Link>
          <button className="btn" onClick={() => setSharing(r)}>Compartir</button>
          <button className="btn danger" onClick={() => setDeleting(r)}>Borrar</button>
        </div></li>
    })}</ul>
    {creating && <Dialog title="Crear presentación" onClose={() => setCreating(false)}>
      <form onSubmit={create} className="stack"><label>Nombre<input name="name" maxLength={120} required autoFocus /></label>
        <div className="row end"><button type="button" className="btn" onClick={() => setCreating(false)}>Cancelar</button><button className="btn primary">Crear</button></div></form></Dialog>}
    {sharing && <Dialog title={`Compartir «${sharing.name}»`} onClose={() => setSharing(undefined)}>
      <div className="share"><QR code={sharing.join_code} /><Code code={sharing.join_code} /><p className="url">{joinUrl(sharing.join_code)}</p></div>
      <div className="row end"><CopyLink code={sharing.join_code} /><button className="btn primary" onClick={() => setSharing(undefined)}>Cerrar</button></div></Dialog>}
    {deleting && <Dialog title={`¿Borrar «${deleting.name}»?`} onClose={() => setDeleting(undefined)}>
      <p>Se borrarán también sus preguntas, sesiones y respuestas. No se puede deshacer.</p>
      <div className="row end"><button className="btn" autoFocus onClick={() => setDeleting(undefined)}>Cancelar</button><button className="btn danger solid" onClick={() => void remove(deleting)}>Borrar presentación</button></div></Dialog>}
  </main>
}
