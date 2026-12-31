import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { initAppCheck } from './lib/appCheck.ts';
import './index.css';

// Initialize environment-configured App Check safely (no-op in Express-only dev mode)
initAppCheck();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
