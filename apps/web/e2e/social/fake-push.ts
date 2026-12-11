import type { Page, Route } from '@playwright/test';
import { CLOUD } from './fake-supabase';

/**
 * Push simulado nos e2e: as funções e tabelas do push no Supabase falso (as regras de verdade
 * são testadas no banco, pelo pgTAP) e um navegador com permissão e `PushManager` falsos (o dev
 * não registra service worker). Registre DEPOIS de `fakeSupabase` (a rota mais nova vence).
 */

export interface FakeReminder {
  id: string;
  tipo: string;
  quando: string;
  titulo?: string;
  detalhe: string;
  url: string;
  geracao: string;
}

export interface FakePushState {
  /** `false`: as tabelas e funções do push não existem (migração não aplicada). */
  migrated: boolean;
  devices: { id: string; label: string; endpoint: string; created_at: string }[];
  prefs: Record<string, unknown>;
  reminders: Map<string, FakeReminder>;
  requests: string[];
  tests: string[];
}

export const pushState = (patch: Partial<FakePushState> = {}): FakePushState => ({
  migrated: true,
  devices: [],
  prefs: {
    tarefas: true,
    habitos: true,
    mostrar_titulo: false,
    silencio_inicio: null,
    silencio_fim: null,
    fuso: 'America/Sao_Paulo',
    hora_dia_inteiro: '09:00:00',
  },
  reminders: new Map(),
  requests: [],
  tests: [],
  ...patch,
});

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const PUSH_PATH =
  /^\/rest\/v1\/(push_subscriptions|notification_prefs|rpc\/(push_|lembretes_|prefs_salvar))/;

export async function fakePush(page: Page, state: FakePushState = pushState()) {
  await page.route(`${CLOUD}/**`, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (!PUSH_PATH.test(path)) return route.fallback();
    state.requests.push(`${req.method()} ${path}`);
    if (!state.migrated) {
      return path.includes('/rpc/')
        ? json(route, { code: 'PGRST202', message: 'Could not find the function' }, 404)
        : json(route, { code: 'PGRST205', message: 'Could not find the table' }, 404);
    }
    if (path === '/rest/v1/push_subscriptions') {
      return json(
        route,
        state.devices.map(({ id, label, created_at }) => ({
          id,
          label,
          created_at,
          last_success_at: null,
        })),
      );
    }
    if (path === '/rest/v1/notification_prefs') {
      const accept = req.headers()['accept'] ?? '';
      return json(route, accept.includes('vnd.pgrst.object') ? state.prefs : [state.prefs]);
    }
    const fn = path.slice('/rest/v1/rpc/'.length);
    const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
    switch (fn) {
      case 'push_registrar_dispositivo': {
        const endpoint = String(body.p_endpoint);
        let device = state.devices.find((d) => d.endpoint === endpoint);
        if (!device) {
          device = {
            id: `dispositivo-${state.devices.length + 1}`,
            label: String(body.p_rotulo),
            endpoint,
            created_at: '2026-11-15T13:00:00Z',
          };
          state.devices.push(device);
        }
        return json(route, { status: 'ok', id: device.id });
      }
      case 'push_remover_dispositivo': {
        state.devices = state.devices.filter((d) => d.id !== body.p_id);
        if (state.devices.length === 0) state.reminders.clear();
        return json(route, 'ok');
      }
      case 'lembretes_sincronizar': {
        if (state.devices.length === 0) return json(route, { status: 'sem_dispositivo' });
        const lote = body.lote as { geracao: string; final: boolean; itens: FakeReminder[] };
        for (const item of lote.itens) {
          state.reminders.set(item.id, { ...item, geracao: lote.geracao });
        }
        if (lote.final) {
          for (const [id, r] of state.reminders) {
            if (r.geracao !== lote.geracao) state.reminders.delete(id);
          }
        }
        return json(route, { status: 'ok' });
      }
      case 'lembretes_limpar_todos':
        state.reminders.clear();
        return json(route, 'ok');
      case 'prefs_salvar': {
        const p = (body.p ?? {}) as Record<string, unknown>;
        state.prefs = { ...state.prefs, ...p };
        return json(route, 'ok');
      }
      case 'push_agendar_teste':
        state.tests.push(String(body.p_dispositivo));
        return json(route, 'ok');
    }
    return json(route, { message: `push não simulado: ${fn}` }, 404);
  });
  return state;
}

/** Marca, no `localStorage`, que a assinatura do navegador falso foi cancelada. */
export const UNSUBSCRIBED_KEY = '__fake_push_cancelada';

/**
 * Navegador com permissão “perguntar”, que concede no pedido, e `PushManager` falso. Como num
 * navegador de verdade, a permissão e a assinatura duram entre as navegações.
 */
export async function fakePushBrowser(page: Page) {
  await page.addInitScript((unsubscribedKey) => {
    const SUB = '__fake_push_assinatura';
    const PERMISSION = '__fake_push_permissao';
    const subscription = {
      endpoint: 'https://push.example.test/assinatura-1',
      getKey: (name: string) => new Uint8Array(name === 'p256dh' ? 65 : 16).fill(7).buffer,
      unsubscribe: () => {
        localStorage.removeItem(SUB);
        localStorage.setItem(unsubscribedKey, '1');
        return Promise.resolve(true);
      },
    };
    const registration = {
      pushManager: {
        getSubscription: () => Promise.resolve(localStorage.getItem(SUB) ? subscription : null),
        subscribe: () => {
          localStorage.setItem(SUB, '1');
          return Promise.resolve(subscription);
        },
      },
    };
    Object.defineProperty(Notification, 'permission', {
      get: () => localStorage.getItem(PERMISSION) ?? 'default',
    });
    Notification.requestPermission = () => {
      localStorage.setItem(PERMISSION, 'granted');
      return Promise.resolve('granted');
    };
    Object.defineProperty(navigator.serviceWorker, 'ready', {
      value: Promise.resolve(registration),
    });
    navigator.serviceWorker.getRegistration = () =>
      Promise.resolve(registration as unknown as ServiceWorkerRegistration);
  }, UNSUBSCRIBED_KEY);
}
