import { useAuth } from '../auth/auth-store';
import { browserStorage } from '../browser-storage';
import { getSupabase } from '../cloud/client';
import { useData } from '../data/app-store';
import { createPushApi } from '../push/api';
import { readLocalPush } from '../push/local';
import { publishOnce } from './publish';
import { deviceTimeZone } from './zone';

/**
 * Liga a publicação dos lembretes ao app. Só roda com a conta logada E este dispositivo ativado
 * (quem não ativou não faz nenhuma requisição nova). Mudanças nos dados são agrupadas (debounce);
 * o que falhar fica no “outbox” e sai quando a rede voltar, no próximo tique (a janela de 14 dias
 * anda com o tempo) ou na próxima abertura do app.
 */

export const PUBLISH_DEBOUNCE_MS = 2_000;
/** Recalcula de hora em hora (o plano só sobe se mudou). */
const TICK_MS = 60 * 60_000;
const RETRY_MS = [30_000, 120_000, 600_000] as const;

let timer: ReturnType<typeof setTimeout> | null = null;
let retries = 0;
let running: Promise<void> = Promise.resolve();
let started = false;

const signedUser = (): string | null => {
  const auth = useAuth.getState();
  return auth.status === 'signed-in' ? auth.user.id : null;
};

async function run(force: boolean): Promise<void> {
  const userId = signedUser();
  const client = getSupabase();
  if (!userId || !client) return;
  const outcome = await publishOnce({
    api: createPushApi(client),
    userId,
    snapshot: useData.getState().snapshot(),
    now: new Date(),
    timeZone: deviceTimeZone(),
    storage: browserStorage(),
    force,
  });
  if (outcome === 'falhou') {
    schedule(RETRY_MS[Math.min(retries, RETRY_MS.length - 1)]);
    retries += 1;
  } else {
    retries = 0;
  }
}

/** Publica agora (encadeado: nunca duas publicações ao mesmo tempo). */
export function publishNow(force = false): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  running = running.then(() => run(force)).catch(() => undefined);
  return running;
}

function schedule(ms = PUBLISH_DEBOUNCE_MS): void {
  const userId = signedUser();
  if (!userId || !readLocalPush(userId)) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void publishNow(), ms);
}

/** Liga o publicador. Chamar uma vez, no início do app. */
export function startReminders(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  useData.subscribe(() => schedule());
  useAuth.subscribe((auth) => {
    if (auth.status === 'signed-in') schedule();
  });
  window.addEventListener('online', () => schedule(0));
  setInterval(() => schedule(0), TICK_MS);
  schedule();
}
