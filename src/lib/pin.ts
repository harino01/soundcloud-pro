// PIN-блокировка: значение VITE_APP_PIN — SHA-256 хеш 4-значного PIN (64 hex-символа).
// Для совместимости также принимаем plain PIN (если значение не похоже на хеш).
// Успешный ввод сохраняет флаг авторизации в localStorage — при следующих запусках PIN не спрашивается,
// пока флаг не сбросят (Настройки → «Заблокировать сейчас»).

import { sha256Hex } from './password';

const AUTH_KEY = 'music-pwa-auth';
const PIN_ENV = (import.meta.env.VITE_APP_PIN ?? '').trim();

export function isPinMode(): boolean {
  return PIN_ENV.length > 0;
}

const looksLikeHash = (v: string) => /^[0-9a-f]{64}$/i.test(v);

export async function verifyPin(pin: string): Promise<boolean> {
  if (!isPinMode()) return true;
  if (looksLikeHash(PIN_ENV)) {
    const hash = await sha256Hex(pin);
    return hash.toLowerCase() === PIN_ENV.toLowerCase();
  }
  return pin === PIN_ENV;
}

export function isPinUnlocked(): boolean {
  try {
    return localStorage.getItem(AUTH_KEY) === '1';
  } catch {
    return false;
  }
}

export function setPinUnlocked(): void {
  try {
    localStorage.setItem(AUTH_KEY, '1');
  } catch {
    /* ignore */
  }
}

export function clearPinUnlocked(): void {
  try {
    localStorage.removeItem(AUTH_KEY);
  } catch {
    /* ignore */
  }
}
