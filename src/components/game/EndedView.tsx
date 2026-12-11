import { useEffect } from 'react'
import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import { keyframes } from '@emotion/react'
import confetti from 'canvas-confetti'
import { getWinningCells, getWinConditionCells } from '../../firebase'
import PostGameStats from './PostGameStats'
import { formatGameTime } from './CallsFeed'
import { sameWord, type ResolvedCall } from '../../calls'
import type { Room, Player, WinCondition } from '../../types'
import type { CardTheme } from '../../themes'
import { maybeAskForReview, noteFinishedRound } from '../../review'

const bounce = keyframes`
  from { transform: translateY(0); }
  to   { transform: translateY(-12px); }
`

interface EndedViewProps {
  room: Room
  nickname: string
  players: Player[]
  isCreator: boolean
  cardTheme?: CardTheme
  onReset: () => void
  onLeave: () => void
  /** Party mode: the round's calls, used to show who called each winning tile. */
  calls?: ResolvedCall[]
  startedAtMs?: number | null
}

/** The winning tiles with who called each one and when: the "show me your card" check. */
function Receipts({ winner, calls, startedAtMs, winCondition }: {
  winner: Player
  calls: ResolvedCall[]
  startedAtMs: number | null
  winCondition: WinCondition
}) {
  const cells = [...getWinConditionCells(winner.marked ?? [], winCondition)].sort((a, b) => a - b)
  const rows = cells
    .map(i => winner.card[i])
    .filter(word => word !== 'FREE')
    .map(word => ({ word, call: calls.find(c => sameWord(c.word, word) && c.state !== 'rejected') }))
    .sort((a, b) => (a.call?.calledAtMs ?? 0) - (b.call?.calledAtMs ?? 0))
  if (rows.length === 0) return null

  return (
    <Paper sx={{ maxWidth: 520, width: '100%', p: 2.5 }}>
      <Typography variant="overline" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 1 }}>
        Receipts
      </Typography>
      <Box component="ol" sx={{ m: 0, pl: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        {rows.map(({ word, call }) => (
          <Box component="li" key={word} sx={{ display: 'flex', gap: 1, alignItems: 'baseline' }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace', minWidth: 40 }}>
              {call ? formatGameTime(call.calledAtMs, startedAtMs) : '—'}
            </Typography>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>{word}</Typography>
              {call && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  called by {call.calledBy}{call.disputedBy ? ' · survived an objection' : ''}{call.resolvedBy ? ' · host ruled' : ''}
                </Typography>
              )}
            </Box>
          </Box>
        ))}
      </Box>
    </Paper>
  )
}

function MiniBoard({ player }: { player: Player }) {
  const winCells = getWinningCells(player.marked ?? [])
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'center' }}>
      <Typography variant="caption" sx={{ fontWeight: 700, mb: 0.5, fontSize: '0.65rem' }} noWrap>
        {player.hasWon ? '\uD83C\uDFC6 ' : ''}{player.nickname}
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(5, 18px)', gap: '2px' }}>
        {(player.card ?? []).map((word, i) => {
          const isWin    = winCells.has(i)
          const isMarked = player.marked?.[i]
          const isFree   = word === 'FREE'
          return (
            <Box
              key={i}
              sx={{
                width: 18,
                height: 18,
                borderRadius: '3px',
                border: '1px solid',
                borderColor: isWin
                  ? '#10b981'
                  : isMarked || isFree
                    ? 'rgba(251,191,36,0.5)'
                    : 'rgba(255,255,255,0.1)',
                background: isWin
                  ? 'rgba(16,185,129,0.35)'
                  : isMarked || isFree
                    ? 'rgba(251,191,36,0.2)'
                    : 'rgba(255,255,255,0.04)',
              }}
            />
          )
        })}
      </Box>
    </Box>
  )
}

export default function EndedView({
  room, nickname, players, isCreator, cardTheme, onReset, onLeave, calls, startedAtMs = null,
}: EndedViewProps) {
  const iWon = room.winner === nickname

  useEffect(() => {
    if (!iWon) return
    const colors = cardTheme?.confettiColors ?? ['#fbbf24', '#f97316', '#3b82f6', '#10b981']
    confetti({ particleCount: 180, spread: 90, origin: { y: 0.65 }, colors })
    const t = setTimeout(() => confetti({ particleCount: 80, spread: 60, origin: { y: 0.55, x: 0.3 }, colors }), 400)
    return () => clearTimeout(t)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const activePlayers = players.filter(p => p.card?.length === 25)
  const winnerPlayer = activePlayers.find(p => p.nickname === room.winner)
  const playedThisRound = activePlayers.some(p => p.nickname === nickname)

  // A round this player played to the end counts towards the Play review (src/reviewPolicy.ts).
  useEffect(() => {
    if (playedThisRound) noteFinishedRound(`${room.code}_${startedAtMs ?? 'unknown'}`)
  }, [playedThisRound, room.code, startedAtMs])

  // Leaving the end screen is the one moment the Android app may ask for a Play review: the game
  // is over and the click is the user gesture Chrome needs to open the app's review screen.
  function handleLeave() {
    if (playedThisRound) maybeAskForReview()
    onLeave()
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', p: 2, gap: 2 }}>
      <Paper
        sx={{
          maxWidth: 380, width: '100%', p: 3.5,
          textAlign: 'center',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.25,
        }}
      >
        <Box sx={{ fontSize: '4rem', lineHeight: 1, animation: `${bounce} 0.6s ease infinite alternate` }}>
          {iWon ? '\uD83C\uDFC6' : '\uD83D\uDE14'}
        </Box>

        <Typography
          variant="h2"
          sx={{
            fontWeight: 900,
            letterSpacing: '-0.03em',
            background: 'linear-gradient(135deg, #fbbf24, #f97316)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
          }}
        >
          BINGO!
        </Typography>

        <Typography variant="h5" sx={{ fontWeight: 800, letterSpacing: '-0.02em' }}>
          {room.winner} wins!
        </Typography>

        <Typography variant="body2" color="text.secondary">
          {iWon ? "That's you — nice ears!" : 'Better luck next round.'}
        </Typography>

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, width: '100%', mt: 1 }}>
          {isCreator ? (
            <Button variant="contained" onClick={onReset}>Play again</Button>
          ) : (
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, py: 1 }}>
              <CircularProgress size={16} thickness={5} />
              <Typography variant="caption" color="text.secondary">
                Waiting for <strong>{room.createdBy}</strong> to start the next round...
              </Typography>
            </Box>
          )}
          <Button variant="outlined" onClick={handleLeave}>Leave game</Button>
        </Box>
      </Paper>

      {calls && winnerPlayer && (
        <Receipts
          winner={winnerPlayer}
          calls={calls}
          startedAtMs={startedAtMs}
          winCondition={(room.winCondition ?? 'line') as WinCondition}
        />
      )}

      {/* Near-miss boards */}
      {activePlayers.length > 1 && (
        <Paper sx={{ maxWidth: 520, width: '100%', p: 2.5 }}>
          <Typography variant="overline" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 2 }}>
            How everyone did
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2.5, justifyContent: 'center' }}>
            {activePlayers.map(p => (
              <MiniBoard key={p.nickname} player={p} />
            ))}
          </Box>
        </Paper>
      )}

      {/* Post-game stats */}
      <PostGameStats
        players={players}
        winner={room.winner ?? ''}
        winCondition={(room.winCondition ?? 'line') as WinCondition}
      />
    </Box>
  )
}
