import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Tooltip from '@mui/material/Tooltip'
import IconButton from '@mui/material/IconButton'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import { useTheme } from '@mui/material/styles'
import { msLeft, tallyVotes, type ResolvedCall } from '../../calls'

interface CallsFeedProps {
  calls: ResolvedCall[]
  nickname: string
  isHost: boolean
  now: number
  startedAtMs: number | null
  onObject: (call: ResolvedCall) => void
  onVote: (call: ResolvedCall, happened: boolean) => void
  onWithdraw: (call: ResolvedCall) => void
  onRule: (call: ResolvedCall, happened: boolean) => void
}

const STATE_CHIP: Record<ResolvedCall['state'], { label: string; color: 'default' | 'warning' | 'success' | 'error' }> = {
  pending:   { label: 'Pending',    color: 'default' },
  voting:    { label: 'Vote',       color: 'warning' },
  confirmed: { label: 'Confirmed',  color: 'success' },
  rejected:  { label: 'Overturned', color: 'error' },
}

export function formatGameTime(ms: number, startedAtMs: number | null): string {
  if (startedAtMs) {
    const s = Math.max(0, Math.round((ms - startedAtMs) / 1000))
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  }
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export default function CallsFeed({
  calls, nickname, isHost, now, startedAtMs, onObject, onVote, onWithdraw, onRule,
}: CallsFeedProps) {
  const { palette } = useTheme()
  const isDark = palette.mode === 'dark'
  const recent = [...calls].sort((a, b) => b.calledAtMs - a.calledAtMs).slice(0, 12)

  return (
    <Box sx={{ minWidth: 210, maxWidth: 280, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <Typography variant="overline" color="text.secondary" sx={{ fontWeight: 700, display: 'block' }}>
        Calls
      </Typography>

      {recent.length === 0 && (
        <Typography variant="caption" color="text.secondary">
          Tap a tile when it happens. Everyone with that tile gets it, and anyone can object.
        </Typography>
      )}

      {recent.map(c => {
        const mine = c.calledBy === nickname
        const open = c.state === 'pending' || c.state === 'voting'
        const left = Math.ceil(msLeft(c, now) / 1000)
        const chip = STATE_CHIP[c.state]
        const { yes, no } = tallyVotes(c)
        const myVote = c.votes?.[nickname]
        const canVote = c.state === 'voting' && !mine && c.disputedBy !== nickname

        return (
          <Paper
            key={c.id}
            sx={{
              px: 1.25, py: 0.75,
              display: 'flex', flexDirection: 'column', gap: 0.5,
              borderColor: c.state === 'voting'
                ? 'warning.main'
                : isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.1)',
              opacity: c.state === 'rejected' ? 0.6 : 1,
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography
                variant="caption"
                sx={{ fontWeight: 700, flex: 1, textDecoration: c.state === 'rejected' ? 'line-through' : 'none' }}
              >
                {c.word}
              </Typography>
              <Chip label={open && left > 0 ? `${chip.label} ${left}s` : chip.label} size="small" color={chip.color}
                sx={{ height: 18, fontSize: '0.62rem', fontWeight: 700 }} />
            </Box>

            <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.66rem' }}>
              {mine ? 'You' : c.calledBy} called it · {formatGameTime(c.calledAtMs, startedAtMs)}
              {c.disputedBy && <> · {c.disputedBy === nickname ? 'you' : c.disputedBy} objected ({yes}👍 {no}👎)</>}
              {c.resolvedBy && <> · host ruled</>}
            </Typography>

            {(open || (isHost && c.state !== 'rejected')) && (
              <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center', flexWrap: 'wrap' }}>
                {c.state === 'pending' && !mine && (
                  <Button size="small" color="warning" variant="outlined" onClick={() => onObject(c)}
                    sx={{ py: 0, minHeight: 24, fontSize: '0.68rem' }}>
                    Objection!
                  </Button>
                )}
                {c.state === 'pending' && mine && (
                  <Button size="small" onClick={() => onWithdraw(c)}
                    sx={{ py: 0, minHeight: 24, fontSize: '0.68rem', color: 'text.secondary' }}>
                    Take back
                  </Button>
                )}
                {canVote && (
                  <>
                    <Button size="small" variant={myVote === true ? 'contained' : 'outlined'} color="success"
                      onClick={() => onVote(c, true)} sx={{ py: 0, minHeight: 24, fontSize: '0.68rem' }}>
                      👍 Happened
                    </Button>
                    <Button size="small" variant={myVote === false ? 'contained' : 'outlined'} color="error"
                      onClick={() => onVote(c, false)} sx={{ py: 0, minHeight: 24, fontSize: '0.68rem' }}>
                      👎 Didn't
                    </Button>
                  </>
                )}
                {isHost && (
                  <Box sx={{ ml: 'auto', display: 'flex' }}>
                    {c.state !== 'confirmed' && (
                      <Tooltip title="Host: confirm">
                        <IconButton size="small" onClick={() => onRule(c, true)} aria-label={`Confirm ${c.word}`}>
                          <CheckIcon sx={{ fontSize: '0.95rem' }} />
                        </IconButton>
                      </Tooltip>
                    )}
                    <Tooltip title="Host: overturn">
                      <IconButton size="small" onClick={() => onRule(c, false)} aria-label={`Overturn ${c.word}`}>
                        <CloseIcon sx={{ fontSize: '0.95rem' }} />
                      </IconButton>
                    </Tooltip>
                  </Box>
                )}
              </Box>
            )}
          </Paper>
        )
      })}
    </Box>
  )
}
