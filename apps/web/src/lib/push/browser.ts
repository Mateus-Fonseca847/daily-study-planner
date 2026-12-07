import { cloudEnabled } from '../cloud/client';
import { detectPlatform } from '../pwa/platform';
import { isStandalone } from '../pwa/pwa-store';
import { PushError, type Subscription } from './api';
import { deviceLabel, pushAvailability, vapidKeyBytes, type PushAvailability } from './support';

/** Chave VAPID pública (variável da Vercel; a privada fica só na Edge Function). */
export const VAPID_PUBLIC_KEY: string | undefined = import.meta.env.VITE_VAPID_PUBLIC_KEY;

export function currentAvailability(): PushAvailability {
  return pushAvailability({
    cloud: cloudEnabled,
    vapidKey: VAPID_PUBLIC_KEY,
    hasServiceWorker: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    hasPushManager: typeof window !== 'undefined' && 'PushManager' in window,
    hasNotification: typeof window !== 'undefined' && 'Notification' in window,
    platform: detectPlatform(navigator.userAgent, navigator.maxTouchPoints),
    standalone: isStandalone(),
  });
}

export type PermissionState = NotificationPermission | 'sem-suporte';

export const currentPermission = (): PermissionState =>
  typeof Notification === 'undefined' ? 'sem-suporte' : Notification.permission;

/**
 * Pede a permissão. Precisa rodar dentro do gesto (clique): é a 1ª coisa do “Ativar”, antes de
 * qualquer `await`.
 */
export function requestPermission(): Promise<NotificationPermission> {
  return Notification.requestPermission();
}

const b64url = (buffer: ArrayBuffer | null): string => {
  if (!buffer) return '';
  let s = '';
  for (const byte of new Uint8Array(buffer)) s += String.fromCharCode(byte);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** Assina o push neste navegador (reaproveita a assinatura existente). */
export async function subscribeBrowser(): Promise<Subscription> {
  if (!VAPID_PUBLIC_KEY) throw new PushError('indisponivel');
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: vapidKeyBytes(VAPID_PUBLIC_KEY),
    }));
  return {
    endpoint: subscription.endpoint,
    p256dh: b64url(subscription.getKey('p256dh')),
    auth: b64url(subscription.getKey('auth')),
    label: deviceLabel(navigator.userAgent, navigator.maxTouchPoints),
  };
}

/** Cancela a assinatura deste navegador (melhor esforço; sem service worker, nada a fazer). */
export async function unsubscribeBrowser(): Promise<void> {
  try {
    if (!('serviceWorker' in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    await subscription?.unsubscribe();
  } catch {
    /* melhor esforço */
  }
}
