import { OPEN_MESSAGE, safeTarget } from './payload';

/** Navegação do app (o roteador registra a sua; até lá, troca a página inteira). */
let navigate: (url: string) => void = (url) => window.location.assign(url);

export function setPushNavigator(fn: (url: string) => void): void {
  navigate = fn;
}

/**
 * Escuta o service worker: o clique numa notificação, com o Daily já aberto, pede para navegar
 * até o destino (revalidado aqui: nunca sai do app).
 */
export function listenPushNavigation(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as { type?: unknown; url?: unknown } | null;
    if (data?.type === OPEN_MESSAGE) navigate(safeTarget(data.url));
  });
}
