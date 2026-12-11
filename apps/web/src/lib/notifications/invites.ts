import { addMinutes } from 'date-fns';
import {
  INVITE_LIMITS,
  inviteSnapshotSchema,
  type InviteSnapshot,
  type InviteState,
  type OccurrenceException,
  type SharedEvent,
  type SharedState,
  type StudyEvent,
} from '@daily/shared';
import { fromLocalIso, minutesBetween, toLocalIso } from '../dates';
import type { Draft } from '../data/repository';
import { nextOccurrences } from '../recurrence/engine';
import { buildOccurrence, indexExceptions } from '../recurrence/expand';
import { isAllDay } from '../reminders/plan';
import type { AcceptedInvite, SentInvite, VisibleInviteState } from './repository';

/**
 * Regras puras dos convites para eventos em conjunto: a máquina de estados, o instantâneo a
 * partir de um evento (e o caminho inverso), a materialização idempotente por `conviteId` e a
 * atualização da marca “Aguardando / Com @amigo” na agenda de quem convidou.
 */

// ── Máquina de estados (a mesma do banco) ────────────────────────────────────────────────────

export type InviteAction = 'aceitar' | 'recusar' | 'cancelar' | 'expirar';

/** Só `pendente` muda; os outros estados são finais. `null` = transição inválida. */
export function nextInviteState(state: InviteState, action: InviteAction): InviteState | null {
  if (state !== 'pendente') return null;
  const next: Record<InviteAction, InviteState> = {
    aceitar: 'aceito',
    recusar: 'recusado',
    cancelar: 'cancelado',
    expirar: 'expirado',
  };
  return next[action];
}

/**
 * Como quem CONVIDOU vê um estado gravado: a recusa nunca aparece (fica “pendente” até vencer e
 * depois “expirado”, igual a quem não respondeu).
 */
export function senderView(state: InviteState, expired: boolean): VisibleInviteState {
  if (state === 'recusado' || state === 'pendente') return expired ? 'expirado' : 'pendente';
  return state;
}

/** A marca na agenda de quem convidou para cada estado visível (`null` = tirar a marca). */
export function sharedStateFor(state: VisibleInviteState): SharedState | null {
  switch (state) {
    case 'pendente':
      return 'aguardando';
    case 'aceito':
      return 'aceito';
    case 'expirado':
    case 'recusado':
      return 'expirado';
    case 'cancelado':
      return null;
  }
}

/** Texto da marca: “Aguardando @bia”, “Com @bia” ou “@bia não respondeu”. */
export function sharedLabel(shared: SharedEvent): string {
  const who = `@${shared.comUsuario}`;
  if (shared.estado === 'aguardando') return `Aguardando ${who}`;
  if (shared.estado === 'expirado') return `${who} não respondeu`;
  return `Com ${who}`;
}

/** Texto para leitores de tela do ícone de pessoas. */
export const sharedAriaLabel = (shared: SharedEvent): string =>
  `Evento em conjunto: ${sharedLabel(shared)}`;

// ── Instantâneo ↔ evento ─────────────────────────────────────────────────────────────────────

export type SnapshotProblem = 'prova' | 'sem_futuro' | 'invalido';

export const SNAPSHOT_PROBLEM_TEXT: Record<SnapshotProblem, string> = {
  prova: 'Provas não podem ser convidadas.',
  sem_futuro: 'Este evento não tem uma data futura para convidar.',
  invalido: 'Confira os dados do evento.',
};

type EventLike = Pick<StudyEvent, 'title' | 'start' | 'end' | 'type' | 'notes'>;

/** O instantâneo de um evento avulso (ou de UMA ocorrência). Títulos e descrições são cortados. */
export function snapshotFromEvent(
  event: EventLike,
  fromSeries = false,
): { ok: true; snapshot: InviteSnapshot } | { ok: false; problem: SnapshotProblem } {
  if (event.type === 'prova') return { ok: false, problem: 'prova' };
  const timed = !isAllDay(event.start);
  const minutes = minutesBetween(event.start, event.end);
  const duration =
    timed && minutes >= INVITE_LIMITS.durationMin
      ? Math.min(minutes, INVITE_LIMITS.durationMax)
      : null;
  const notes = event.notes.trim().slice(0, INVITE_LIMITS.descriptionMax);
  const candidate: InviteSnapshot = {
    titulo: event.title.trim().slice(0, INVITE_LIMITS.titleMax),
    data: event.start.slice(0, 10),
    hora: timed ? event.start.slice(11, 16) : null,
    duracao_min: duration,
    tipo: event.type,
    descricao: notes || null,
    ...(fromSeries ? { de_serie: true } : {}),
  };
  const parsed = inviteSnapshotSchema.safeParse(candidate);
  return parsed.success ? { ok: true, snapshot: parsed.data } : { ok: false, problem: 'invalido' };
}

/**
 * Numa série, só a PRIMEIRA ocorrência futura (a partir de `today`, inclusive) vai no convite, já
 * com a alteração pontual dela; puladas são ignoradas. `null` se a série não tem mais nenhuma.
 */
export function firstFutureOccurrence(
  series: StudyEvent,
  exceptions: readonly OccurrenceException[],
  today: string,
): StudyEvent | null {
  if (!series.recurrence) return series.start.slice(0, 10) >= today ? series : null;
  const index = indexExceptions(exceptions.filter((e) => e.eventId === series.id));
  const anchor = series.start.slice(0, 10);
  for (const date of nextOccurrences(series.recurrence, anchor, today, 20)) {
    const view = buildOccurrence(series, date, index.get(`${series.id}@${date}`));
    if (view) return view;
  }
  return null;
}

/** O evento local criado a partir de um instantâneo (quem aceitou, ou um convite pelo formulário). */
export function eventFromSnapshot(
  snapshot: InviteSnapshot,
  shared: SharedEvent,
  now: Date,
): Draft<StudyEvent> {
  const start = `${snapshot.data}T${snapshot.hora ?? '23:59'}:00`;
  const end =
    snapshot.hora && snapshot.duracao_min
      ? toLocalIso(addMinutes(fromLocalIso(start), snapshot.duracao_min))
      : start;
  return {
    type: snapshot.tipo,
    title: snapshot.titulo,
    start,
    end,
    subjectId: null,
    status: 'pendente',
    notes: snapshot.descricao ?? '',
    subtasks: [],
    createdAt: toLocalIso(now),
    compartilhado: shared,
  };
}

/** Quem convidou não é mais alcançável: a marca ainda precisa de um @. */
export const UNKNOWN_USERNAME = 'amigo';

// ── Materialização (quem aceitou) ────────────────────────────────────────────────────────────

export interface MaterializationPlan {
  /** Aceites que ainda não têm evento local. */
  create: AcceptedInvite[];
  /** Já existem (outra chamada, outra aba ou outro aparelho via sincronização). */
  existing: string[];
}

/** Idempotente por `conviteId`: um aceite repetido nunca cria um segundo evento. */
export function planMaterialization(
  events: readonly StudyEvent[],
  accepted: readonly AcceptedInvite[],
): MaterializationPlan {
  const have = new Set(events.flatMap((e) => (e.compartilhado ? [e.compartilhado.conviteId] : [])));
  const seen = new Set<string>();
  const plan: MaterializationPlan = { create: [], existing: [] };
  for (const item of accepted) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (have.has(item.id)) plan.existing.push(item.id);
    else plan.create.push(item);
  }
  return plan;
}

export const sharedForAccepted = (item: AcceptedInvite): SharedEvent => ({
  conviteId: item.id,
  comUsuario: item.from?.username || UNKNOWN_USERNAME,
  papel: 'convidado',
  estado: 'aceito',
});

// ── Estado dos convites enviados (quem convidou) ─────────────────────────────────────────────

export interface SentUpdate {
  eventId: string;
  /** A marca nova (`undefined` = tirar a marca: convite cancelado em outro aparelho). */
  next: SharedEvent | undefined;
}

/**
 * O que muda nos eventos de quem convidou depois de ler `convites_listar`. Só toca eventos com
 * `papel: 'convidante'`; um convite que sumiu da lista enquanto “aguardando” foi cancelado.
 */
export function planSentUpdates(
  events: readonly StudyEvent[],
  sent: readonly SentInvite[],
): SentUpdate[] {
  const byId = new Map(sent.map((s) => [s.id, s]));
  const updates: SentUpdate[] = [];
  for (const event of events) {
    const mark = event.compartilhado;
    if (!mark || mark.papel !== 'convidante') continue;
    const invite = byId.get(mark.conviteId);
    if (!invite) {
      if (mark.estado === 'aguardando') updates.push({ eventId: event.id, next: undefined });
      continue;
    }
    const estado = sharedStateFor(invite.state);
    if (estado === null) {
      updates.push({ eventId: event.id, next: undefined });
      continue;
    }
    const comUsuario = invite.to?.username || mark.comUsuario;
    if (estado !== mark.estado || comUsuario !== mark.comUsuario)
      updates.push({ eventId: event.id, next: { ...mark, estado, comUsuario } });
  }
  return updates;
}
