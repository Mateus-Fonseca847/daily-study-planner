/**
 * Lógica pura da Edge Function `send-due-reminders` (sem Deno, sem rede): monta a carga, decide
 * TTL e urgência, reenvia com recuo e classifica as respostas. O envio de verdade (Web Push com
 * aes128gcm e JWT VAPID) fica atrás da interface `PushSender`, simulada nos testes
 * (`apps/web/src/lib/push/edge-logic.test.ts`).
 */

export type ReminderKind = 'tarefa' | 'habito' | 'teste';

export interface Device {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Um lembrete devolvido por `lembretes_coletar_vencidos`. */
export interface DueReminder {
  usuario: string;
  id: string;
  tipo: ReminderKind;
  /** `null` quando a pessoa não mostra títulos. */
  titulo: string | null;
  detalhe: string;
  url: string;
  dispositivos: Device[];
}

/** Carga lida pelo service worker (`apps/web/src/lib/push/payload.ts`). */
export interface PushPayload {
  v: 1;
  titulo: string;
  corpo: string;
  tag: string;
  url: string;
}

export type Urgency = 'very-low' | 'low' | 'normal' | 'high';

export interface SendOptions {
  /** Segundos que o serviço de push guarda a mensagem se o aparelho estiver desligado. */
  ttl: number;
  urgency: Urgency;
}

/** Resposta do serviço de push: o status HTTP ou `null` (falha de rede). */
export type SendResult = { status: number } | { status: null; error: string };

export interface PushSender {
  send(device: Device, payload: string, options: SendOptions): Promise<SendResult>;
}

/** O que volta ao banco (`lembretes_registrar_resultado`). */
export interface DeliveryReport {
  entregues: string[];
  expirados: string[];
  falhas: { usuario: string; id: string }[];
}

/** Novas tentativas (além da primeira) e o recuo entre elas. */
export const MAX_RETRIES = 3;
export const BACKOFF_MS = [500, 1_000, 2_000] as const;
/** Envios simultâneos por execução (CPU do plano gratuito). */
export const CONCURRENCY = 8;
/** Lembretes por execução (o cron roda a cada minuto). */
export const BATCH_LIMIT = 100;

const TITLES: Record<ReminderKind, string> = {
  tarefa: 'Lembrete de tarefa',
  habito: 'Lembrete de hábito',
  teste: 'Daily',
};

/** Carga da notificação. Sem título liberado, diz só o tipo (o detalhe traz a hora). */
export function buildPayload(reminder: DueReminder): PushPayload {
  const title = reminder.titulo?.trim();
  return {
    v: 1,
    titulo: title ? title.slice(0, 80) : TITLES[reminder.tipo],
    corpo: reminder.detalhe.slice(0, 200),
    tag: reminder.id,
    url: reminder.url,
  };
}

/**
 * TTL e urgência. O lembrete vale até 15 min depois da hora (depois disso o banco o dá como
 * atrasado); tarefa e teste são urgentes (acordam o aparelho), hábito é normal.
 */
export function sendOptions(kind: ReminderKind): SendOptions {
  return kind === 'habito'
    ? { ttl: 15 * 60, urgency: 'normal' }
    : { ttl: kind === 'teste' ? 5 * 60 : 15 * 60, urgency: 'high' };
}

export type Outcome = 'entregue' | 'expirado' | 'falhou';

/** 2xx entregue; 404/410 a assinatura morreu; 429, 5xx e rede valem nova tentativa. */
export function classify(result: SendResult): Outcome | 'tentar_de_novo' {
  if (result.status === null) return 'tentar_de_novo';
  if (result.status >= 200 && result.status < 300) return 'entregue';
  if (result.status === 404 || result.status === 410) return 'expirado';
  if (result.status === 429 || result.status >= 500) return 'tentar_de_novo';
  return 'falhou';
}

/** Envia a um dispositivo com até `MAX_RETRIES` novas tentativas e recuo. */
export async function deliver(
  sender: PushSender,
  device: Device,
  payload: string,
  options: SendOptions,
  sleep: (ms: number) => Promise<void>,
): Promise<Outcome> {
  for (let attempt = 0; ; attempt += 1) {
    let result: SendResult;
    try {
      result = await sender.send(device, payload, options);
    } catch (error) {
      result = { status: null, error: String(error) };
    }
    const outcome = classify(result);
    if (outcome !== 'tentar_de_novo') return outcome;
    if (attempt >= MAX_RETRIES) return 'falhou';
    await sleep(BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)] ?? 2_000);
  }
}

/** Roda `tasks` com no máximo `limit` ao mesmo tempo. */
async function pool<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    while (next < tasks.length) {
      const index = next++;
      results[index] = await tasks[index]!();
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Entrega um lote: cada lembrete vai a todos os dispositivos dele. Um lembrete só “falha” se
 * nenhum dispositivo recebeu; dispositivos com 404/410 são apagados.
 */
export async function deliverAll(
  reminders: readonly DueReminder[],
  sender: PushSender,
  sleep: (ms: number) => Promise<void>,
): Promise<DeliveryReport> {
  const report: DeliveryReport = { entregues: [], expirados: [], falhas: [] };
  const delivered = new Set<string>();
  const expired = new Set<string>();

  const tasks = reminders.map((reminder) => async () => {
    const payload = JSON.stringify(buildPayload(reminder));
    const options = sendOptions(reminder.tipo);
    const outcomes = await Promise.all(
      reminder.dispositivos.map(async (device) => {
        const outcome = await deliver(sender, device, payload, options, sleep);
        if (outcome === 'entregue') delivered.add(device.id);
        if (outcome === 'expirado') expired.add(device.id);
        return outcome;
      }),
    );
    if (!outcomes.includes('entregue')) {
      report.falhas.push({ usuario: reminder.usuario, id: reminder.id });
    }
  });
  await pool(tasks, CONCURRENCY);

  report.entregues = [...delivered].filter((id) => !expired.has(id)).sort();
  report.expirados = [...expired].sort();
  return report;
}

/** Comparação em tempo constante (o segredo do cron não vaza pelo tempo de resposta). */
export function safeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}

/** O segredo do cron confere? Segredo curto ou ausente no ambiente = sempre recusa. */
export function authorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 32 || header === null) return false;
  return safeEqual(header, secret);
}

/** Valida a resposta de `lembretes_coletar_vencidos` (descarta itens malformados). */
export function parseDue(value: unknown): DueReminder[] {
  if (!Array.isArray(value)) return [];
  const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
  return value.flatMap((item): DueReminder[] => {
    if (typeof item !== 'object' || item === null) return [];
    const r = item as Record<string, unknown>;
    if (!str(r.usuario) || !str(r.id) || !str(r.detalhe) || !str(r.url)) return [];
    if (r.tipo !== 'tarefa' && r.tipo !== 'habito' && r.tipo !== 'teste') return [];
    const devices = Array.isArray(r.dispositivos) ? r.dispositivos : [];
    const dispositivos = devices.flatMap((d): Device[] => {
      const x = (d ?? {}) as Record<string, unknown>;
      return str(x.id) && str(x.endpoint) && str(x.p256dh) && str(x.auth)
        ? [{ id: x.id, endpoint: x.endpoint, p256dh: x.p256dh, auth: x.auth }]
        : [];
    });
    return [
      {
        usuario: r.usuario,
        id: r.id,
        tipo: r.tipo,
        titulo: str(r.titulo) ? r.titulo : null,
        detalhe: r.detalhe,
        url: r.url,
        dispositivos,
      },
    ];
  });
}
