import { useState } from 'react'
import Dialog from '@mui/material/Dialog'
import DialogContent from '@mui/material/DialogContent'
import DialogActions from '@mui/material/DialogActions'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import MobileStepper from '@mui/material/MobileStepper'

const TOUR_SEEN_KEY = 'bingo_tour_seen'

/** True until the player has finished or skipped the tour once on this device. */
export function shouldShowTour(): boolean {
  try {
    return localStorage.getItem(TOUR_SEEN_KEY) !== '1'
  } catch {
    return false
  }
}

function markTourSeen() {
  try {
    localStorage.setItem(TOUR_SEEN_KEY, '1')
  } catch { /* private mode: show it again next time */ }
}

const STEPS = [
  {
    emoji: '🎉',
    title: 'Bingo for anything you watch together',
    text: 'Movie night, match day, a TV finale or a long meeting: everyone gets their own 5×5 card of things that might happen.',
  },
  {
    emoji: '🔗',
    title: 'Create a room, share the code',
    text: 'Tap "Create a new room", pick a word pack or write your own list, then share the code or link. Friends join in seconds, no account needed.',
  },
  {
    emoji: '👆',
    title: 'Saw it happen? Call it!',
    text: 'Tap a tile when it happens and it lights up on every card that has it. Think someone is bluffing? Hit "Objection!" and the room votes.',
  },
  {
    emoji: '🏆',
    title: 'First full line wins',
    text: 'Complete a row, column or diagonal (or corners, X or blackout, if the host picks it). Wins unlock new card themes and achievements.',
  },
]

interface HowToPlayTourProps {
  open: boolean
  onClose: () => void
}

export default function HowToPlayTour({ open, onClose }: HowToPlayTourProps) {
  const [step, setStep] = useState(0)
  const last = step === STEPS.length - 1
  const current = STEPS[step]

  function finish() {
    markTourSeen()
    setStep(0)
    onClose()
  }

  return (
    <Dialog open={open} onClose={finish} fullWidth maxWidth="xs" aria-labelledby="tour-title" disableRestoreFocus>
      <DialogContent sx={{ textAlign: 'center', pt: 4, minHeight: 230 }}>
        <Typography sx={{ fontSize: '3rem', lineHeight: 1, mb: 2 }} aria-hidden>
          {current.emoji}
        </Typography>
        <Typography id="tour-title" variant="h6" sx={{ fontWeight: 800, mb: 1, letterSpacing: '-0.01em' }}>
          {current.title}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {current.text}
        </Typography>
      </DialogContent>
      <Box sx={{ px: 2 }}>
        <MobileStepper
          variant="dots"
          steps={STEPS.length}
          position="static"
          activeStep={step}
          elevation={0}
          sx={{ justifyContent: 'center', background: 'transparent', border: 0, boxShadow: 'none' }}
          backButton={null}
          nextButton={null}
        />
      </Box>
      <DialogActions sx={{ justifyContent: 'space-between', px: 2, pb: 2 }}>
        <Button color="inherit" onClick={step === 0 ? finish : () => setStep(s => s - 1)}>
          {step === 0 ? 'Skip' : 'Back'}
        </Button>
        <Button variant="contained" onClick={last ? finish : () => setStep(s => s + 1)}>
          {last ? "Let's play" : 'Next'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
