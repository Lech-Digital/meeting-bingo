import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { rememberAppVersion } from './review'

// The Android app's launch parameter, read before anything can change the URL.
rememberAppVersion()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
