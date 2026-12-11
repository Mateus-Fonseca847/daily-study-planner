import type { SupabaseClient } from '@supabase/supabase-js';
import type { PlannedReminder } from '../reminders/plan';

/**
 * Lembretes push sobre o Supabase. Toda escrita passa pelas funções do banco (o cliente só lê
 * as próprias linhas de dispositivos e preferências). Tabela ou função ausente (migração não
 * aplicada) = “ainda não disponível”; o resto do app segue igual.
 */

export type PushErrorKind =
  | 'indisponivel'
  | 'offline'
  | 'rede'
  | 'sem_login'
  | 'limite'
  | 'limite_dispositivos'
  | 'sem_dispositivo'
  | 'nao_encontrado'
  | 'invalido'
  | 'negada'
  | 'desconhecido';

export const PUSH_MESSAGES: Record<PushErrorKind, string> = {
  indisponivel:
    'As notificações ainda não estão disponíveis. O resto do Daily funciona normalmente.',
  offline: 'Você está sem internet. As notificações precisam de conexão para mudar.',
  rede: 'Não foi possível falar com o servidor. Tente de novo.',
  sem_login: 'Entre com sua conta Google para receber notificações.',
  limite: 'Muitas tentativas em pouco tempo. Espere um pouco e tente de novo.',
  limite_dispositivos: 'Sua conta já tem 10 dispositivos. Remova um para ativar este.',
  sem_dispositivo: 'Este dispositivo não está mais ativado. Ative de novo para receber lembretes.',
  nao_encontrado: 'Este dispositivo não foi encontrado.',
  invalido: 'Não foi possível salvar. Confira os dados e tente de novo.',
  negada: 'As notificações estão bloqueadas neste navegador.',
  desconhecido: 'Algo deu errado. Tente de novo.',
};

export class PushError extends Error {
  constructor(readonly kind: PushErrorKind) {
    super(PUSH_MESSAGES[kind]);
    this.name = 'PushError';
  }
}

const MISSING_CODES = new Set(['42P01', 'PGRST205', 'PGRST202', '42883', 'PGRST106']);
const KNOWN = new Set(Object.keys(PUSH_MESSAGES));

/** Erro do Supabase ou de rede → `PushError`. */
export function toPushError(error: unknown): PushError {
  if (error instanceof PushError) return error;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new PushError('offline');
  }
  const e = (error ?? {}) as { code?: unknown; message?: unknown; name?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const message = typeof e.message === 'string' ? e.message : '';
  if (MISSING_CODES.has(code)) return new PushError('indisponivel');
  if (code === '42501' || /push:sem_login/.test(message)) return new PushError('sem_login');
  if (e.name === 'TypeError' || /fetch|network/i.test(message)) return new PushError('rede');
  return new PushError('desconhecido');
}

/** Código devolvido por uma função (`'ok'` ou o problema) → lança se não for `'ok'`. */
function ensureOk(status: unknown): void {
  if (status === 'ok') return;
  throw new PushError(
    typeof status === 'string' && KNOWN.has(status) ? (status as PushErrorKind) : 'desconhecido',
  );
}

export interface PushDevice {
  id: string;
  label: string;
  createdAt: string;
  lastSuccessAt: string | null;
}

export interface NotificationPrefs {
  tasks: boolean;
  habits: boolean;
  showTitle: boolean;
  quietStart: string | null;
  quietEnd: string | null;
  allDayTime: string;
}

export const DEFAULT_PREFS: NotificationPrefs = {
  tasks: true,
  habits: true,
  showTitle: false,
  quietStart: null,
  quietEnd: null,
  allDayTime: '09:00',
};

export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
}

export interface SyncBatch {
  geracao: string;
  final: boolean;
  itens: PlannedReminder[];
}

export interface PushApi {
  registerDevice(sub: Subscription): Promise<string>;
  removeDevice(id: string): Promise<void>;
  listDevices(): Promise<PushDevice[]>;
  loadPrefs(): Promise<NotificationPrefs>;
  savePrefs(prefs: Partial<NotificationPrefs> & { timeZone?: string }): Promise<void>;
  sync(batch: SyncBatch): Promise<void>;
  clearAll(): Promise<void>;
  sendTest(deviceId: string): Promise<void>;
}

const hhmm = (value: unknown): string | null =>
  typeof value === 'string' && /^\d{2}:\d{2}/.test(value) ? value.slice(0, 5) : null;

export function createPushApi(client: SupabaseClient): PushApi {
  async function rpc(fn: string, args?: Record<string, unknown>): Promise<unknown> {
    let result: { data: unknown; error: unknown };
    try {
      result = await client.rpc(fn, args);
    } catch (error) {
      throw toPushError(error);
    }
    if (result.error) throw toPushError(result.error);
    return result.data;
  }

  return {
    async registerDevice(sub) {
      const data = (await rpc('push_registrar_dispositivo', {
        p_endpoint: sub.endpoint,
        p_p256dh: sub.p256dh,
        p_auth: sub.auth,
        p_rotulo: sub.label,
      })) as { status?: unknown; id?: unknown } | null;
      ensureOk(data?.status);
      if (typeof data?.id !== 'string') throw new PushError('desconhecido');
      return data.id;
    },
    async removeDevice(id) {
      ensureOk(await rpc('push_remover_dispositivo', { p_id: id }));
    },
    async listDevices() {
      const { data, error } = await client
        .from('push_subscriptions')
        .select('id, label, created_at, last_success_at')
        .order('created_at');
      if (error) throw toPushError(error);
      return (data ?? []).map((r: Record<string, unknown>) => ({
        id: String(r.id),
        label: String(r.label),
        createdAt: String(r.created_at),
        lastSuccessAt: typeof r.last_success_at === 'string' ? r.last_success_at : null,
      }));
    },
    async loadPrefs() {
      const { data, error } = await client
        .from('notification_prefs')
        .select('tarefas, habitos, mostrar_titulo, silencio_inicio, silencio_fim, hora_dia_inteiro')
        .maybeSingle();
      if (error) throw toPushError(error);
      if (!data) return { ...DEFAULT_PREFS };
      const r = data as Record<string, unknown>;
      return {
        tasks: r.tarefas !== false,
        habits: r.habitos !== false,
        showTitle: r.mostrar_titulo === true,
        quietStart: hhmm(r.silencio_inicio),
        quietEnd: hhmm(r.silencio_fim),
        allDayTime: hhmm(r.hora_dia_inteiro) ?? DEFAULT_PREFS.allDayTime,
      };
    },
    async savePrefs(prefs) {
      const p: Record<string, unknown> = {};
      if (prefs.tasks !== undefined) p.tarefas = prefs.tasks;
      if (prefs.habits !== undefined) p.habitos = prefs.habits;
      if (prefs.showTitle !== undefined) p.mostrar_titulo = prefs.showTitle;
      if (prefs.quietStart !== undefined) p.silencio_inicio = prefs.quietStart;
      if (prefs.quietEnd !== undefined) p.silencio_fim = prefs.quietEnd;
      if (prefs.allDayTime !== undefined) p.hora_dia_inteiro = prefs.allDayTime;
      if (prefs.timeZone !== undefined) p.fuso = prefs.timeZone;
      ensureOk(await rpc('prefs_salvar', { p }));
    },
    async sync(batch) {
      const data = (await rpc('lembretes_sincronizar', { lote: batch })) as {
        status?: unknown;
      } | null;
      ensureOk(data?.status);
    },
    async clearAll() {
      ensureOk(await rpc('lembretes_limpar_todos'));
    },
    async sendTest(deviceId) {
      ensureOk(await rpc('push_agendar_teste', { p_dispositivo: deviceId }));
    },
  };
}
