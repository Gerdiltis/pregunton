import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
if (!url || !key) throw new Error('Faltan VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY (mira .env.example)')

export const supabase = createClient(url, key)

const messages: Record<string, string> = {
  nickname_taken: 'Ese apodo ya está en uso. Prueba con otro.',
  bad_nickname: 'Escribe un apodo de 1 a 24 caracteres.',
  not_open: 'La sesión todavía no está abierta.',
  session_full: 'La sesión está completa (180 participantes).',
  already_answered: 'Tu respuesta ya estaba registrada.',
  closed: 'La pregunta ya se ha cerrado.',
  session_open: 'Hay una sesión en marcha. Termínala para poder editar.',
  no_slides: 'Añade al menos una pregunta antes de presentar.',
  incomplete_slides: 'Hay preguntas sin completar: revisa enunciados, opciones y respuesta correcta.',
  not_allowed: 'Tu cuenta no tiene permiso para hacer esto.',
}
export class AppError extends Error {
  constructor(public code: string) {
    super(messages[code] ?? 'No se ha podido conectar. Comprueba tu conexión y vuelve a intentarlo.')
  }
}

export async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new AppError(error.message)
  return data as T
}
