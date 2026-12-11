/// <reference lib="webworker" />
import {
  FALLBACK_PAYLOAD,
  OPEN_MESSAGE,
  parsePushPayload,
  safeTarget,
  toNotification,
} from './payload';

/** Lê a carga do evento `push` sem lançar (corpo vazio ou JSON inválido → `null`). */
function readPayload(event: PushEvent): unknown {
  try {
    return event.data?.json() ?? null;
  } catch {
    return null;
  }
}

/**
 * Abre o destino: se já houver uma janela do Daily, foca e pede a ela que navegue (sem
 * recarregar, respeitando o bloqueio do Modo Foco); senão abre uma janela nova.
 */
async function openTarget(sw: ServiceWorkerGlobalScope, url: string): Promise<void> {
  const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const own = windows.find((c) => new URL(c.url).origin === sw.location.origin);
  if (own) {
    own.postMessage({ type: OPEN_MESSAGE, url });
    await own.focus().catch(() => undefined);
    return;
  }
  await sw.clients.openWindow(url);
}

/** Liga `push` e `notificationclick` no service worker. */
export function bindPushHandlers(sw: ServiceWorkerGlobalScope): void {
  sw.addEventListener('push', (event) => {
    const payload = parsePushPayload(readPayload(event)) ?? FALLBACK_PAYLOAD;
    const { title, options } = toNotification(payload);
    event.waitUntil(sw.registration.showNotification(title, options));
  });

  sw.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const data = event.notification.data as { url?: unknown } | null;
    event.waitUntil(openTarget(sw, safeTarget(data?.url)));
  });
}
