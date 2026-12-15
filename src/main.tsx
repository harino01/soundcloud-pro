import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Регистрация Service Worker (только в проде, чтобы dev не ловил «залипший» кэш).
// SW кэширует оболочку приложения — сайт открывается офлайн и ставится на экран «Домой».
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('[PWA] Не удалось зарегистрировать Service Worker:', err);
    });
  });
}
