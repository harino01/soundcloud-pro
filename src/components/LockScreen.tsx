import { useEffect, useRef, useState } from 'react';
import { verifyPassword, markUnlocked } from '../lib/password';
import { isPinMode, verifyPin, setPinUnlocked } from '../lib/pin';

interface Props {
  onUnlock: () => void;
}

/**
 * Экран блокировки.
 * - PIN-режим (VITE_APP_PIN задан): ввод 4-значного PIN, после успеха флаг в localStorage.
 * - Иначе: прежняя парольная форма (хеш пароля в IndexedDB).
 */
export default function LockScreen({ onUnlock }: Props) {
  const pinMode = isPinMode();
  const [pin, setPin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const submitPin = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const ok = await verifyPin(value);
    setBusy(false);
    if (ok) {
      setPinUnlocked();
      onUnlock();
    } else {
      setError('Неверный PIN');
      setPin('');
      inputRef.current?.focus();
    }
  };

  const handlePinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
    setPin(digits);
    setError('');
    if (digits.length === 4) void submitPin(digits);
  };

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError('');
    const ok = await verifyPassword(password);
    setBusy(false);
    if (ok) {
      markUnlocked();
      onUnlock();
    } else {
      setError('Неверный пароль');
      setPassword('');
    }
  };

  if (pinMode) {
    return (
      <div className="lock-screen">
        <form className="lock-card" onSubmit={(e) => { e.preventDefault(); if (pin.length === 4) void submitPin(pin); }}>
          <div className="lock-icon" aria-hidden>
            <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="#ff5500" strokeWidth="1.8">
              <rect x="4" y="10" width="16" height="10" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
              <circle cx="12" cy="15" r="1.6" fill="#ff5500" stroke="none" />
            </svg>
          </div>
          <h1>Music PWA</h1>
          <p className="lock-sub">Введите 4-значный PIN-код</p>

          <div className="pin-dots" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={`pin-dot ${i < pin.length ? 'filled' : ''} ${error ? 'error' : ''}`} />
            ))}
          </div>
          <input
            ref={inputRef}
            className="pin-input"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={pin}
            onChange={handlePinChange}
            aria-label="PIN-код"
          />
          {error && <div className="form-error">{error}</div>}
          <button type="submit" className="btn-primary" disabled={busy || pin.length < 4}>
            {busy ? 'Проверка…' : 'Войти'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="lock-screen">
      <form className="lock-card" onSubmit={submitPassword}>
        <div className="lock-icon" aria-hidden>
          <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="#ff5500" strokeWidth="1.8">
            <rect x="4" y="10" width="16" height="10" rx="2" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            <circle cx="12" cy="15" r="1.6" fill="#ff5500" stroke="none" />
          </svg>
        </div>
        <h1>Music PWA</h1>
        <p className="lock-sub">Введите пароль, чтобы открыть библиотеку</p>
        <input
          ref={inputRef}
          type="password"
          autoComplete="current-password"
          placeholder="Пароль"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <div className="form-error">{error}</div>}
        <button type="submit" className="btn-primary" disabled={busy || !password}>
          {busy ? 'Проверка…' : 'Разблокировать'}
        </button>
      </form>
    </div>
  );
}
