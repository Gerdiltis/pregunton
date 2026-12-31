import { useEffect, useState } from 'react'
import { rpc, supabase } from './supabase'
import type { LiveState } from './types'

// Diferencia entre el reloj del servidor y el de este dispositivo.
let offset = 0
export function syncClock(serverNow: string, sentAt: number) {
  const received = Date.now()
  offset = new Date(serverNow).getTime() - (sentAt + received) / 2
}
export const serverNow = () => Date.now() + offset

export function useServerNow(active: boolean) {
  const [now, set] = useState(serverNow)
  useEffect(() => {
    if (!active) return
    set(serverNow())
    const t = setInterval(() => set(serverNow()), 100)
    return () => clearInterval(t)
  }, [active])
  return now
}

export function listen(session: string, shard: number | string, onState: (s: LiveState) => void, onReady: () => void) {
  const channel = supabase.channel(`s:${session}:${shard}`, { config: { private: true } })
  let gone = false
  channel.on('broadcast', { event: 'state' }, m => onState(m.payload as LiveState))
  supabase.realtime.setAuth().then(() => {
    if (!gone) channel.subscribe(status => { if (status === 'SUBSCRIBED') onReady() })
  })
  return () => { gone = true; void supabase.removeChannel(channel) }
}

// 40 alumnos por canal y 600 ms entre canales: por debajo de 100 mensajes/s.
const GAP = 600
let run = 0
export async function pushToAll(session: string, shards: number) {
  const mine = ++run
  for (let i = 0; i < shards; i++) {
    if (mine !== run) return
    // Si un aviso falla, los alumnos lo recuperan con su consulta periódica.
    void rpc('push_state', { p_session: session, p_shard: i }).catch(() => {})
    if (i < shards - 1) await new Promise(r => setTimeout(r, GAP))
  }
}
