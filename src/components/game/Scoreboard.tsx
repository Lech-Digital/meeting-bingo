import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import LinearProgress from '@mui/material/LinearProgress'
import { useTheme } from '@mui/material/styles'
import type { Player } from '../../types'
import type { CallRecord } from '../../calls'

interface ScoreboardProps {
  players: Player[]
  nickname: string
  /** Party mode: each player's calls and how many the room overturned. */
  records?: Record<string, CallRecord>
}

export default function Scoreboard({ players, nickname, records }: ScoreboardProps) {
  const { palette } = useTheme()
  const isDark = palette.mode === 'dark'

  const sorted = [...players].sort((a, b) => {
    if (a.hasWon !== b.hasWon) return a.hasWon ? -1 : 1
    return (b.marked?.filter(Boolean).length ?? 0) - (a.marked?.filter(Boolean).length ?? 0)
  })

  const myCount = players.find(p => p.nickname === nickname)?.marked?.filter(Boolean).length ?? 0

  return (
    <Box sx={{ minWidth: 210, maxWidth: 280, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <Typography variant="overline" color="text.secondary" sx={{ fontWeight: 700, display: 'block' }}>
        Scoreboard
      </Typography>

      {sorted.map(p => {
        const count = p.marked?.filter(Boolean).length ?? 0
        const pct = Math.round((count / 25) * 100)

        return (
          <Paper
            key={p.nickname}
            sx={{
              px: 1.25, py: 0.75,
              display: 'grid',
              gridTemplateColumns: '1fr auto auto',
              alignItems: 'center',
              gap: 1,
              borderColor: p.hasWon
                ? 'success.main'
                : p.nickname === nickname
                  ? 'rgba(59,130,246,0.45)'
                  : isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.1)',
              background: p.hasWon ? 'rgba(16,185,129,0.07)' : undefined,
            }}
          >
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="caption" noWrap sx={{ fontWeight: 600, display: 'block' }}>
                {p.hasWon ? '🏆 ' : ''}{p.nickname}{p.nickname === nickname ? ' ★' : ''}
              </Typography>
              {records && (
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.62rem' }}>
                  {records[p.nickname]?.calls ?? 0} calls
                  {(records[p.nickname]?.overturned ?? 0) > 0 && ` · ${records[p.nickname].overturned} overturned 🤥`}
                </Typography>
              )}
            </Box>
            <LinearProgress
              variant="determinate"
              value={pct}
              sx={{
                width: 44, height: 5, borderRadius: 3,
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
                '& .MuiLinearProgress-bar': {
                  background: 'linear-gradient(90deg, #3b82f6, #06b6d4)',
                  borderRadius: 3,
                },
              }}
            />
            <Typography variant="caption" color="text.secondary" noWrap>
              {count}/25
            </Typography>
          </Paper>
        )
      })}

      <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', mt: 0.5 }}>
        {myCount} / 25 marked
      </Typography>
    </Box>
  )
}
