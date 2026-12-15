// Парольная защита: храним только SHA-256 хеш пароля (hex) в IndexedDB.
// Сам пароль нигде не сохраняется.

import { getSetting, setSetting, deleteSetting } from '../db';

const PASSWORD_KEY = 'passwordHash';
const UNLOCKED_SESSION_KEY = 'music-pwa-unlocked';

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function getPasswordHash(): Promise<string | null> {
  return (await getSetting<string>(PASSWORD_KEY)) ?? null;
}

export async function hasPassword(): Promise<boolean> {
  return (await getPasswordHash()) !== null;
}

export async function setPassword(password: string): Promise<void> {
  const hash = await sha256Hex(password);
  await setSetting(PASSWORD_KEY, hash);
  markUnlocked();
}

export async function removePassword(): Promise<void> {
  await deleteSetting(PASSWORD_KEY);
  markUnlocked();
}

export async function verifyPassword(password: string): Promise<boolean> {
  const stored = await getPasswordHash();
  if (!stored) return true;
  const hash = await sha256Hex(password);
  return hash === stored;
}

/** Разблокировано в текущей сессии вкладки (sessionStorage живёт до закрытия вкладки). */
export function isUnlocked(): boolean {
  try {
    return sessionStorage.getItem(UNLOCKED_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function markUnlocked(): void {
  try {
    sessionStorage.setItem(UNLOCKED_SESSION_KEY, '1');
  } catch {
    /* ignore */
  }
}

export function lockNow(): void {
  try {
    sessionStorage.removeItem(UNLOCKED_SESSION_KEY);
  } catch {
    /* ignore */
  }
}
