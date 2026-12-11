import { useState } from 'react'
import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import TextField from '@mui/material/TextField'
import Button from '@mui/material/Button'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import Chip from '@mui/material/Chip'
import SettingsIcon from '@mui/icons-material/Settings'
import HelpOutlineIcon from '@mui/icons-material/HelpOutlineOutlined'
import HowToPlayTour, { shouldShowTour } from '../components/HowToPlayTour'
import { createRoom, joinRoom } from '../firebase'
import { DEFAULT_WORDS } from '../constants'
import type { WinCondition, MarkingMode } from '../types'

interface LobbyPageProps {
  nickname: string
  onJoin: (code: string) => void
  onSettings: () => void
}

const WIN_CONDITIONS: { value: WinCondition; label: string }[] = [
  { value: 'line', label: 'Line' },
  { value: 'corners', label: 'Corners' },
  { value: 'x_pattern', label: 'X Pattern' },
  { value: 'blackout', label: 'Blackout' },
]

const MARKING_MODES: { value: MarkingMode; label: string; hint: string }[] = [
  { value: 'party', label: 'Party', hint: 'Tapping a tile calls it for the whole room. Anyone can object, and the room votes.' },
  { value: 'honour', label: 'Honour', hint: 'Everyone marks their own card. Good for playing apart, on trust.' },
]

export default function LobbyPage({ nickname, onJoin, onSettings }: LobbyPageProps) {
  const [joinCode, setJoinCode] = useState(
    () => new URLSearchParams(window.location.search).get('room') ?? ''
  )
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [joining, setJoining] = useState(false)
  const [showCreateSettings, setShowCreateSettings] = useState(false)
  const [winCondition, setWinCondition] = useState<WinCondition>('line')
  const [markingMode, setMarkingMode] = useState<MarkingMode>('party')
  const [tourOpen, setTourOpen] = useState(shouldShowTour)

  async function handleCreate() {
    setCreating(true)
    setError('')
    try {
      const code = await createRoom(nickname, DEFAULT_WORDS, winCondition, markingMode)
      onJoin(code)
    } catch (e) {
      setError((e as Error).message)
      setCreating(false)
    }
  }

  async function handleJoin(e: { preventDefault(): void }) {
    e.preventDefault()
    if (!joinCode.trim()) return
    setJoining(true)
    setError('')
    try {
      const code = await joinRoom(joinCode, nickname)
      onJoin(code)
    } catch (e) {
      setError((e as Error).message)
      setJoining(false)
    }
  }

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', p: 2 }}>
      <Paper sx={{ width: '100%', maxWidth: 420, p: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', mb: 3 }}>
          <Box sx={{ flex: 1 }}>
            <Typography variant="overline" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}>
              Hey, <strong>{nickname}</strong>!
            </Typography>
            <Typography variant="h5" sx={{ fontWeight: 800, letterSpacing: '-0.02em' }}>
              What do you want to do?
            </Typography>
          </Box>
          <Tooltip title="How to play">
            <IconButton size="small" onClick={() => setTourOpen(true)} sx={{ mt: 0.5 }} aria-label="How to play">
              <HelpOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Settings">
            <IconButton size="small" onClick={onSettings} sx={{ mt: 0.5 }} aria-label="Settings">
              <SettingsIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>

        {!showCreateSettings ? (
          <Button
            variant="contained"
            size="large"
            fullWidth
            onClick={() => setShowCreateSettings(true)}
            disabled={creating}
          >
            Create a new room
          </Button>
        ) : (
          <Paper variant="outlined" sx={{ p: 2, mb: 0.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {/* Win Condition */}
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                Win Condition
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                {WIN_CONDITIONS.map(wc => (
                  <Chip
                    key={wc.value}
                    label={wc.label}
                    size="small"
                    onClick={() => setWinCondition(wc.value)}
                    color={winCondition === wc.value ? 'primary' : 'default'}
                    variant={winCondition === wc.value ? 'filled' : 'outlined'}
                    sx={{ fontWeight: 600 }}
                  />
                ))}
              </Box>
            </Box>

            {/* Marking mode */}
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                Marking
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                {MARKING_MODES.map(m => (
                  <Chip
                    key={m.value}
                    label={m.label}
                    size="small"
                    onClick={() => setMarkingMode(m.value)}
                    color={markingMode === m.value ? 'primary' : 'default'}
                    variant={markingMode === m.value ? 'filled' : 'outlined'}
                    sx={{ fontWeight: 600 }}
                  />
                ))}
              </Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
                {MARKING_MODES.find(m => m.value === markingMode)?.hint}
              </Typography>
            </Box>

            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button
                variant="contained"
                size="large"
                fullWidth
                onClick={handleCreate}
                disabled={creating}
              >
                {creating ? 'Creating room...' : 'Create Room \u2192'}
              </Button>
              <Button
                size="small"
                onClick={() => setShowCreateSettings(false)}
                sx={{ color: 'text.secondary', minWidth: 'auto' }}
              >
                Cancel
              </Button>
            </Box>
          </Paper>
        )}

        <Divider sx={{ my: 2.5, color: 'text.secondary', fontSize: '0.75rem' }}>or join an existing one</Divider>

        <Box component="form" onSubmit={handleJoin} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <TextField
            placeholder="Room code"
            value={joinCode}
            // Only with a mouse: on phones the keyboard would pop up and hide "Create a new room"
            autoFocus={!tourOpen && window.matchMedia?.('(pointer: fine)').matches}
            onChange={e => setJoinCode(e.target.value.toUpperCase())}
            slotProps={{
              htmlInput: {
                maxLength: 6,
                style: {
                  textAlign: 'center',
                  letterSpacing: '0.2em',
                  fontSize: '1.2rem',
                  fontFamily: 'monospace',
                },
              },
            }}
          />
          <Button
            variant="outlined"
            type="submit"
            size="large"
            fullWidth
            disabled={joining || joinCode.trim().length < 1}
          >
            {joining ? 'Joining...' : 'Join room'}
          </Button>
        </Box>

        {error && (
          <Typography variant="caption" color="error" sx={{ display: 'block', mt: 1.5, textAlign: 'center' }}>
            {error}
          </Typography>
        )}
      </Paper>
      <HowToPlayTour open={tourOpen} onClose={() => setTourOpen(false)} />
    </Box>
  )
}
