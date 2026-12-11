/**
 * Edge Function `send-due-reminders` (Deno, Supabase). Chamada a cada minuto pelo pg_cron (via
 * pg_net) com o cabeçalho `x-cron-secret`. Coleta os lembretes vencidos, entrega por Web Push
 * (aes128gcm, JWT VAPID, biblioteca `web-push` fixada) e informa o resultado ao banco.
 *
 * Segredos (nunca no Git; `supabase secrets set`, docs/push-setup.md): PUSH_CRON_SECRET,
 * VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT. SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY
 * já existem no ambiente das Edge Functions; a chave de serviço só existe aqui.
 * Implantar com `--no-verify-jwt` (a autenticação é o segredo compartilhado).
 */
import { createClient } from 'jsr:@supabase/supabase-js@2.118.0';
import webpush from 'npm:web-push@3.6.7';
import { authorized, BATCH_LIMIT, deliverAll, parseDue, type PushSender } from './logic.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): unknown;
};

const env = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`variável ausente: ${name}`);
  return value;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const sender: PushSender = {
  async send(device, payload, options) {
    try {
      const response = await webpush.sendNotification(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
        payload,
        { TTL: options.ttl, urgency: options.urgency, contentEncoding: 'aes128gcm' },
      );
      return { status: response.statusCode };
    } catch (error) {
      const status = (error as { statusCode?: unknown }).statusCode;
      return typeof status === 'number'
        ? { status }
        : { status: null, error: error instanceof Error ? error.message : 'rede' };
    }
  },
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ erro: 'método' }, 405);
  if (!authorized(request.headers.get('x-cron-secret'), Deno.env.get('PUSH_CRON_SECRET'))) {
    return json({ erro: 'não autorizado' }, 401);
  }

  webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await db.rpc('lembretes_coletar_vencidos', { limite: BATCH_LIMIT });
  if (error) {
    console.error('coletar falhou', error.code, error.message);
    return json({ erro: 'coletar' }, 500);
  }
  const due = parseDue(data);
  if (due.length === 0) return json({ lembretes: 0 });

  const report = await deliverAll(due, sender, sleep);
  const saved = await db.rpc('lembretes_registrar_resultado', { resultado: report });
  if (saved.error) console.error('registrar falhou', saved.error.code, saved.error.message);

  // Só contagens no log (nada de endereço, título ou id de pessoa).
  const summary = {
    lembretes: due.length,
    entregues: report.entregues.length,
    expirados: report.expirados.length,
    falhas: report.falhas.length,
  };
  console.log('send-due-reminders', JSON.stringify(summary));
  return json(summary);
});
