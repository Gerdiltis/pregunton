// Todo lo que se guarda en el navegador del alumno.
export interface HistoryItem {
  key: string; name: string; at: string; question: string
  answer: string | null; correct: boolean | null; points: number
}
const HISTORY = 'pregunton:historial'
const tokenKey = (code: string) => `pregunton:token:${code}`

function read(key: string) { try { return localStorage.getItem(key) } catch { return null } }
function write(key: string, value: string | null) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { /* modo privado */ }
}

export const getToken = (code: string) => read(tokenKey(code))
export const setToken = (code: string, token: string | null) => write(tokenKey(code), token)
export const getNickname = () => read('pregunton:apodo') ?? ''
export const setNickname = (n: string) => write('pregunton:apodo', n)

export function getHistory(): HistoryItem[] {
  try { return JSON.parse(read(HISTORY) ?? '[]') } catch { return [] }
}
export function addHistory(item: HistoryItem) {
  const all = getHistory()
  if (!all.some(h => h.key === item.key)) write(HISTORY, JSON.stringify([item, ...all].slice(0, 300)))
}
export const clearHistory = () => write(HISTORY, null)
