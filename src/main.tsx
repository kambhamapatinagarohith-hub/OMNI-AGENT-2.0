import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import { registerOmniServiceWorker } from './lib/pwa';
import App from './App';
import './index.css';

registerOmniServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary variant="fullscreen" sectionName="Workspace">
      <App />
    </ErrorBoundary>
  </StrictMode>
);
