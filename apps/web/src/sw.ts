/// <reference lib="webworker" />
/**
 * Service worker do Daily (estratégia `injectManifest` do vite-plugin-pwa).
 *
 * Faz exatamente o que o `generateSW` fazia antes (pré-cache do app shell, limpeza de caches
 * antigos, navegação caindo no `index.html` e atualização só quando o usuário aceita) e acrescenta
 * as notificações push dos lembretes (`./lib/push/sw-handlers`).
 */
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import type { PrecacheEntry } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { bindPushHandlers } from './lib/push/sw-handlers';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (PrecacheEntry | string)[];
};

// Pré-cache de todo o app shell (a lista é injetada no build).
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
// Links diretos a qualquer rota (inclusive offline) caem no index.html do pré-cache.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));

// Atualização por aviso: o worker novo fica esperando até o app pedir (botão “Atualizar”).
// `registerSW(...)(true)` do workbox-window manda exatamente esta mensagem.
self.addEventListener('message', (event) => {
  if ((event.data as { type?: unknown } | null)?.type === 'SKIP_WAITING') void self.skipWaiting();
});

bindPushHandlers(self);
