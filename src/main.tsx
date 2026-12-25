import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Inter is bundled with the app (no requests to font services); the same weights as before.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import App from './App.tsx';
import './index.css';
import { initMonitoring } from './lib/monitoring';
import { ADMIN_HOST } from './lib/config';

void initMonitoring();

// The admin address has its own tab title.
if (window.location.hostname === ADMIN_HOST) document.title = 'KARVEX Admin';

// Scrolling the mouse wheel over a focused number field would silently change the amount in it.
// Take focus off the field instead, so the page scrolls and the value stays as typed.
document.addEventListener('wheel', (e) => {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement && el.type === 'number' && e.target === el) el.blur();
}, { passive: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
