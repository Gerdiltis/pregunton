export type SlideType = 'quiz' | 'poll'
export type ChartType = 'bars' | 'columns' | 'donut'
export type Phase = 'lobby' | 'question' | 'results' | 'leaderboard' | 'ended'

export interface EditSlide {
  id: string; type: SlideType; question: string; options: string[]
  seconds: number; points: number; correct: number | null; chart: ChartType
}
export interface Ranked { nickname: string; score: number; rank: number }
export interface LiveState {
  session_id: string; version: number; phase: Phase; name: string
  starts_at: string | null; ends_at: string | null; server_now: string
  slide?: { id: string; type: SlideType; question: string; options: string[]; seconds: number; points: number; chart: ChartType; index: number; total: number }
  correct?: number | null; counts?: number[]; scored?: boolean; top?: Ranked[]
}
export interface HostState extends LiveState {
  participants: { id: string; nickname: string }[]; shards: number; answered: number
}
export interface Me {
  nickname: string; shard: number; choice: number | null
  score?: number; rank?: number; correct?: boolean | null; points?: number
}
export type GuestState = { status: 'ok'; me: Me; state: LiveState } | { status: 'gone' | 'kicked' }

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']
