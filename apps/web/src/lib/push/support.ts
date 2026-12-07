import type { InstallPlatform } from '../pwa/platform';

/**
 * Se este aparelho pode receber push (puro). Ordem: infraestrutura (nuvem e chave VAPID) →
 * iPhone/iPad fora do app instalado (o Safari só entrega push ao app na Tela de Início) → suporte
 * do navegador.
 */
export type PushAvailability = 'indisponivel' | 'ios-instalar' | 'sem-suporte' | 'ok';

export interface PushEnvironment {
  cloud: boolean;
  vapidKey: string | undefined;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  platform: InstallPlatform;
  standalone: boolean;
}

export function pushAvailability(env: PushEnvironment): PushAvailability {
  if (!env.cloud || !env.vapidKey) return 'indisponivel';
  if (env.platform === 'ios' && !env.standalone) return 'ios-instalar';
  if (!env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) return 'sem-suporte';
  return 'ok';
}

/** Chave VAPID pública (base64url) → bytes para `pushManager.subscribe`. */
export function vapidKeyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Rótulo do dispositivo na lista (“Chrome no Windows”), só a partir do navegador. */
export function deviceLabel(userAgent: string, maxTouchPoints = 0): string {
  const ua = userAgent.toLowerCase();
  const browser = /edg\//.test(ua)
    ? 'Edge'
    : /firefox|fxios/.test(ua)
      ? 'Firefox'
      : /opr\/|opera/.test(ua)
        ? 'Opera'
        : /samsungbrowser/.test(ua)
          ? 'Samsung Internet'
          : /chrome|crios|chromium/.test(ua)
            ? 'Chrome'
            : /safari/.test(ua)
              ? 'Safari'
              : 'Navegador';
  const system = /iphone/.test(ua)
    ? 'iPhone'
    : /ipad/.test(ua) || (ua.includes('macintosh') && maxTouchPoints > 1)
      ? 'iPad'
      : /android/.test(ua)
        ? 'Android'
        : /windows/.test(ua)
          ? 'Windows'
          : /mac os|macintosh/.test(ua)
            ? 'Mac'
            : /cros/.test(ua)
              ? 'Chromebook'
              : /linux/.test(ua)
                ? 'Linux'
                : null;
  return system ? `${browser} no ${system}` : browser;
}
