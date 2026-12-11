import { z } from 'zod';

/**
 * Convites para eventos em conjunto e caixa de entrada (Prompt 20). As regras são iguais às do
 * banco (supabase/migrations/20261211000002_inbox_functions.sql): o banco é quem garante; aqui é
 * conveniência (validar antes de enviar e explicar os limites).
 */

export const INVITE_LIMITS = {
  /** Convites enviados por dia. */
  sendsPerDay: 20,
  /** Convites pendentes enviados ao mesmo tempo. */
  pendingSent: 20,
  /** Pendentes para a mesma pessoa. */
  pendingPerPerson: 10,
  /** Validade máxima (ou até o início do evento, o que vier antes). */
  validDays: 30,
  titleMax: 80,
  descriptionMax: 500,
  durationMin: 5,
  durationMax: 1440,
} as const;

/** Estados gravados de um convite. Quem convidou nunca vê `recusado` (vê `pendente`/`expirado`). */
export const INVITE_STATES = ['pendente', 'aceito', 'recusado', 'cancelado', 'expirado'] as const;
export type InviteState = (typeof INVITE_STATES)[number];

/** Tipos de evento que podem ser convidados (Prova não). */
export const INVITE_EVENT_TYPES = ['tarefa', 'especial'] as const;
export type InviteEventType = (typeof INVITE_EVENT_TYPES)[number];

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida.')
  .refine((d) => {
    const parsed = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
  }, 'Data inválida.');

/**
 * O instantâneo do evento, como o servidor o guarda (as chaves em português são as do banco).
 * `duracao_min` só com `hora`. `de_serie`: veio de uma série (só a 1ª ocorrência futura).
 */
export const inviteSnapshotSchema = z
  .object({
    titulo: z
      .string()
      .trim()
      .min(1, 'Informe o título.')
      .max(INVITE_LIMITS.titleMax, `Use no máximo ${INVITE_LIMITS.titleMax} caracteres.`),
    data: dateString,
    hora: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida.')
      .nullish(),
    duracao_min: z
      .number()
      .int()
      .min(INVITE_LIMITS.durationMin, `Duração mínima de ${INVITE_LIMITS.durationMin} min.`)
      .max(INVITE_LIMITS.durationMax, 'Duração máxima de 24 h.')
      .nullish(),
    tipo: z.enum(INVITE_EVENT_TYPES),
    descricao: z
      .string()
      .max(
        INVITE_LIMITS.descriptionMax,
        `Use no máximo ${INVITE_LIMITS.descriptionMax} caracteres.`,
      )
      .nullish(),
    de_serie: z.boolean().optional(),
  })
  .strict()
  .refine((s) => s.duracao_min == null || s.hora != null, {
    message: 'A duração precisa de um horário.',
    path: ['duracao_min'],
  });

export type InviteSnapshot = z.infer<typeof inviteSnapshotSchema>;

/** Papel de quem guarda o evento compartilhado. */
export const SHARED_ROLES = ['convidante', 'convidado'] as const;
export type SharedRole = (typeof SHARED_ROLES)[number];

/**
 * Situação do evento compartilhado NA AGENDA de quem o guarda: quem convidou começa em
 * `aguardando` e passa a `aceito`, ou a `expirado` (sem dizer se foi recusa); quem foi convidado
 * já nasce `aceito`.
 */
export const SHARED_STATES = ['aguardando', 'aceito', 'expirado'] as const;
export type SharedState = (typeof SHARED_STATES)[number];

/** Marca de evento em conjunto (v8). `comUsuario`: o @ da outra pessoa, para “Com @fulano”. */
export const sharedEventSchema = z.object({
  conviteId: z.uuid(),
  comUsuario: z.string().min(1).max(20),
  papel: z.enum(SHARED_ROLES),
  estado: z.enum(SHARED_STATES).default('aceito'),
});
export type SharedEvent = z.infer<typeof sharedEventSchema>;

/** Tipos de notificação da caixa de entrada. */
export const NOTIFICATION_TYPES = [
  'amizade_pedido',
  'amizade_aceita',
  'convite_evento',
  'convite_aceito',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
