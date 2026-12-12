import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
// Montserrat bundled locally (latin + latin-ext for ă â î ș ț).
import '@fontsource/montserrat/latin-600.css'
import '@fontsource/montserrat/latin-ext-600.css'
import '@fontsource/montserrat/latin-700.css'
import '@fontsource/montserrat/latin-ext-700.css'
import '@fontsource/montserrat/latin-800.css'
import '@fontsource/montserrat/latin-ext-800.css'
import '@fontsource/montserrat/latin-900.css'
import '@fontsource/montserrat/latin-ext-900.css'
import './index.css'
import App from './App'
import { applyTheme } from './theme'

applyTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
