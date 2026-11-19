import { useState } from 'react'
import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import LinearProgress from '@mui/material/LinearProgress'
import CloseIcon from '@mui/icons-material/Close'
import { msLeft, OBJECTION_WINDOW_MS, VOTE_WINDOW_MS, type ResolvedCall } from '../../calls'

interface CallPromptProps {
  calls: ResolvedCall[]
  nickname: string
  now: number
  onObject: (call: ResolvedCall) => void
  onVote: (call: ResolvedCall, happened: boolean) => void
}

/**
 * A bar pinned to the bottom of the screen so calls are noticed on phones, where the
 * calls feed sits below the board. A vote that needs this player takes priority over
 * a fresh call by someone else.
 */
export default function CallPrompt({ calls, nickname, now, onObject, onVote }: CallPromptProps) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const key = (c: ResolvedCall) => `${c.id}:${c.calledAtMs}`

  const vote = calls.find(c =>
    c.state === 'voting' && c.calledBy !== nickname && c.disputedBy !== nickname && c.votes?.[nickname] === undefined
  )
  const fresh = calls
    .filter(c => c.state === 'pending' && c.calledBy !== nickname && !dismissed.has(key(c)))
    .sort((a, b) => b.calledAtMs - a.calledAtMs)[0]

  const call = vote ?? fresh
  if (!call) return null

  const isVote = call === vote
  const total = isVote ? VOTE_WINDOW_MS : OBJECTION_WINDOW_MS
  const left = msLeft(call, now)

  return (
    <Box
      sx={{
        position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 1200,
        display: 'flex', justifyContent: 'center', p: 1.5, pointerEvents: 'none',
      }}
    >
      <Paper
        role="status"
        elevation={8}
        sx={{
          pointerEvents: 'auto', width: '100%', maxWidth: 440, overflow: 'hidden',
          borderColor: isVote ? 'warning.main' : 'primary.main',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, pt: 1.25, pb: 1 }}>
          <Box sx={{ fontSize: '1.4rem', lineHeight: 1 }} aria-hidden>{isVote ? '⚖️' : '🔔'}</Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.3 }}>
              {isVote
                ? <><strong>{call.calledBy}</strong> called it, <strong>{call.disputedBy}</strong> objects. Did it happen?</>
                : <><strong>{call.calledBy}</strong> called</>}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 800 }} noWrap>{call.word}</Typography>
          </Box>
          {isVote ? (
            <Box sx={{ display: 'flex', gap: 0.75 }}>
              <Button size="small" variant="contained" color="success" onClick={() => onVote(call, true)}>👍</Button>
              <Button size="small" variant="contained" color="error" onClick={() => onVote(call, false)}>👎</Button>
            </Box>
          ) : (
            <>
              <Button size="small" variant="outlined" color="warning" onClick={() => onObject(call)}>
                Objection!
              </Button>
              <IconButton size="small" aria-label="Dismiss"
                onClick={() => setDismissed(prev => new Set(prev).add(key(call)))}>
                <CloseIcon fontSize="small" />
              </IconButton>
            </>
          )}
        </Box>
        <LinearProgress
          variant="determinate"
          value={Math.max(0, Math.min(100, (left / total) * 100))}
          color={isVote ? 'warning' : 'primary'}
          sx={{ height: 3 }}
        />
      </Paper>
    </Box>
  )
}
