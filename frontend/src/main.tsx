import { StrictMode, Fragment } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import './lib/csrfDebug' // Enable CSRF debugging

// Use StrictMode only in development to prevent double-mounting issues
// In production, StrictMode's double-mount behavior can cause unnecessary API calls
const Root = import.meta.env.DEV ? StrictMode : Fragment;

console.log('[APP] Starting in', import.meta.env.DEV ? 'DEVELOPMENT' : 'PRODUCTION', 'mode');
console.log('[APP] StrictMode:', import.meta.env.DEV ? 'ENABLED' : 'DISABLED');

createRoot(document.getElementById('root')!).render(
  <Root>
    <App />
  </Root>,
)
