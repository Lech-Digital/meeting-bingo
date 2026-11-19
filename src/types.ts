export type GameMode = 'classic'
export type WinCondition = 'line' | 'corners' | 'x_pattern' | 'blackout'
/** party: tiles are marked by calls the room can dispute. honour: everyone marks their own card. */
export type MarkingMode = 'party' | 'honour'

export interface Room {
  code: string
  createdBy: string
  status: 'waiting' | 'playing' | 'ended'
  words: string[]
  winner: string | null
  wordsLocked?: boolean
  gameMode: GameMode
  winCondition: WinCondition
  calledWords: string[]
  /** Missing on rooms created before party mode existed; treat those as 'honour'. */
  markingMode?: MarkingMode
  startedAt?: { toMillis(): number } | null
}

export interface Call {
  id: string
  word: string
  calledBy: string
  calledAtMs: number
  status: 'open' | 'disputed' | 'confirmed' | 'rejected'
  disputedBy?: string
  disputedAtMs?: number
  /** Nickname → "it happened" vote. */
  votes?: Record<string, boolean>
  /** Set when the host ruled on the call. */
  resolvedBy?: string
  /** Earlier callers of this word whose calls were overturned. */
  rejectedBy?: string[]
}

export interface Player {
  nickname: string
  card: string[]
  marked: boolean[]
  hasWon: boolean
}

export interface UserProfile {
  nickname: string
  lastSeen: { toDate(): Date }
}

export interface Reaction {
  id: string
  nickname: string
  emoji: string
  sentAt: { toDate(): Date } | null
}

export interface ChatMessage {
  id: string
  nickname: string
  text: string
  sentAt: { toDate(): Date } | null
}
