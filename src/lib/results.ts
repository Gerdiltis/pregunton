import type { ChartType, SlideType } from './types'

export interface ResultSlide {
  id: string; type: SlideType; question: string; options: string[]; seconds: number; points: number
  chart: ChartType; correct: number | null; counts: number[]
}
export interface Results {
  name: string; started_at: string; ended_at: string | null; slides: ResultSlide[]
  participants: { id: string; nickname: string; score: number; rank: number; hits: number }[]
  responses: { participant_id: string; slide_id: string; choice: number; correct: boolean | null; points: number; seconds: number | null }[]
}
export const answersOf = (s: ResultSlide) => s.counts.reduce((a, b) => a + b, 0)
/** Aciertos entre quienes respondieron; null si no hay nada que calcular. */
export const hitRate = (s: ResultSlide) => s.type === 'quiz' && s.correct !== null && answersOf(s) ? s.counts[s.correct] / answersOf(s) : null
export function overallRate(r: Results) {
  const quiz = r.slides.filter(s => hitRate(s) !== null), all = quiz.reduce((a, s) => a + answersOf(s), 0)
  return all ? quiz.reduce((a, s) => a + s.counts[s.correct!], 0) / all : null
}
export const asPercent = (n: number | null) => n === null ? '–' : `${Math.round(n * 100)} %`
export const longDate = (iso: string) => new Date(iso).toLocaleString('es', { dateStyle: 'long', timeStyle: 'short' })
