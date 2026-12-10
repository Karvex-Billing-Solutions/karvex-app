import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Inter is bundled with the app (no requests to font services); the same weights as before.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import App from './App.tsx';
import './index.css';
import { initMonitoring } from './lib/monitoring';

void initMonitoring();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
