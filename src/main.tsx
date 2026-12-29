import './services/tauriBridge'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { GlobalTooltipProvider } from './components/Tooltip.tsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <GlobalTooltipProvider />
  </React.StrictMode>,
)
