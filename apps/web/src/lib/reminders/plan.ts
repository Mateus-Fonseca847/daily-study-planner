import type { DataSnapshot, EventType, Habit } from '@daily/shared';
import { shiftDay } from '../dates';
import { buildHabitContext, isDone, isRestDay, isScheduled } from '../habits';
import { expandEvents } from '../recurrence';
import { localToUtc, utcToLocal } from './zone';

/**
 * Materialização dos lembretes (puro): a partir dos dados, os próximos disparos que o servidor
 * vai entregar. O servidor não conhece tarefas nem hábitos; só recebe esta lista.
 */

/** Só os disparos dos próximos 14 dias são publicados (o app republica conforme o tempo passa). */
export const REMINDER_WINDOW_DAYS = 14;
/** Teto de pendentes por publicação (o mesmo do banco). */
export const REMINDER_CAP = 300;
/** Dias além da janela em que o início de um compromisso ainda gera disparo (30 dias antes). */
const MAX_LEAD_DAYS = 31;

export interface ReminderSettings {
  tasks: boolean;
  habits: boolean;
  /** Enviar o título (só vai ao servidor se a pessoa escolheu mostrá-lo). */
  showTitle: boolean;
  /** Hora dos lembretes de compromisso “dia inteiro” (`HH:mm`). */
  allDayTime: string;
  /** Fuso IANA do aparelho. */
  timeZone: string;
}

export const DEFAULT_REMINDER_SETTINGS: Omit<ReminderSettings, 'timeZone'> = {
  tasks: true,
  habits: true,
  showTitle: false,
  allDayTime: '09:00',
};

export type ReminderKind = 'tarefa' | 'habito';

/** Um disparo, no formato que `lembretes_sincronizar` recebe. */
export interface PlannedReminder {
  id: string;
  tipo: ReminderKind;
  /** Instante UTC (ISO). */
  quando: string;
  titulo?: string;
  detalhe: string;
  url: string;
}

/** Ids aceitos pelo banco: os de dados reais (uuid) cabem; o resto não gera lembrete. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export const taskReminderId = (eventId: string, date: string, beforeMin: number): string =>
  `tarefa:${eventId}@${date}:${beforeMin}`;
export const habitReminderId = (habitId: string, date: string): string =>
  `habito:${habitId}:${date}`;

/**
 * Compromisso “dia inteiro”: o prazo padrão de uma tarefa sem hora (23:59) ou meia-noite. O
 * lembrete sai na hora escolhida para o dia inteiro, `beforeMin` arredondado para dias.
 */
export const isAllDay = (start: string): boolean => {
  const time = start.slice(11, 16);
  return time === '23:59' || time === '00:00';
};

const TYPE_WORD: Record<EventType, string> = {
  tarefa: 'Tarefa',
  prova: 'Prova',
  especial: 'Compromisso',
};

const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

/** Texto curto da notificação (vai mesmo sem título): tipo, dia e hora. */
export function taskDetail(
  type: EventType,
  startDate: string,
  startTime: string | null,
  fireDate: string,
): string {
  const word = TYPE_WORD[type];
  const day = startDate === fireDate ? null : shortDate(startDate);
  if (startTime === null) return day ? `${word} em ${day}` : `${word} hoje`;
  return day ? `${word} em ${day} às ${startTime}` : `${word} às ${startTime}`;
}

interface Window {
  nowMs: number;
  endMs: number;
}

const inWindow = (instant: Date, w: Window) =>
  instant.getTime() > w.nowMs && instant.getTime() <= w.endMs;

function taskReminders(
  snapshot: DataSnapshot,
  today: string,
  w: Window,
  settings: ReminderSettings,
): PlannedReminder[] {
  const candidates = snapshot.events.filter((e) => (e.reminders?.length ?? 0) > 0);
  if (candidates.length === 0) return [];
  const window = { from: today, to: shiftDay(today, REMINDER_WINDOW_DAYS + MAX_LEAD_DAYS) };
  const out: PlannedReminder[] = [];
  for (const view of expandEvents(candidates, snapshot.exceptions, window, today)) {
    // Concluída ou cancelada (inclusive só esta ocorrência): nenhum lembrete.
    if (view.status !== 'pendente' || !SAFE_ID.test(view.seriesId)) continue;
    const startDate = view.start.slice(0, 10);
    if (startDate < today) continue;
    const idDate = view.originalDate ?? startDate;
    const allDay = isAllDay(view.start);
    for (const { beforeMin } of view.reminders ?? []) {
      const fire = allDay
        ? localToUtc(
            shiftDay(startDate, -Math.floor(beforeMin / 1440)),
            settings.allDayTime,
            settings.timeZone,
          )
        : new Date(
            localToUtc(startDate, view.start.slice(11, 16), settings.timeZone).getTime() -
              beforeMin * 60_000,
          );
      if (!inWindow(fire, w)) continue;
      const fireDate = utcToLocal(fire, settings.timeZone).date;
      out.push({
        id: taskReminderId(view.seriesId, idDate, beforeMin),
        tipo: 'tarefa',
        quando: fire.toISOString(),
        ...(settings.showTitle ? { titulo: view.title } : {}),
        detalhe: taskDetail(
          view.type,
          startDate,
          allDay ? null : view.start.slice(11, 16),
          fireDate,
        ),
        url: `/calendario?visao=dia&data=${startDate}`,
      });
    }
  }
  return out;
}

function habitReminders(
  snapshot: DataSnapshot,
  today: string,
  w: Window,
  settings: ReminderSettings,
): PlannedReminder[] {
  const habits = snapshot.habits.filter(
    (h): h is Habit & { reminder: NonNullable<Habit['reminder']> } =>
      h.reminder?.enabled === true && SAFE_ID.test(h.id),
  );
  if (habits.length === 0) return [];
  const ctx = buildHabitContext(snapshot, today);
  const out: PlannedReminder[] = [];
  for (const habit of habits) {
    for (let i = 0; i <= REMINDER_WINDOW_DAYS; i += 1) {
      const date = shiftDay(today, i);
      // Agenda, arquivamento e fim; descanso não lembra; o dia já cumprido não lembra.
      if (!isScheduled(habit, date) || isRestDay(ctx, habit.id, date)) continue;
      if (date === today && isDone(habit, date, ctx)) continue;
      const fire = localToUtc(date, habit.reminder.time, settings.timeZone);
      if (!inWindow(fire, w)) continue;
      out.push({
        id: habitReminderId(habit.id, date),
        tipo: 'habito',
        quando: fire.toISOString(),
        ...(settings.showTitle ? { titulo: habit.name } : {}),
        detalhe: `Hoje às ${habit.reminder.time}`,
        url: '/habitos',
      });
    }
  }
  return out;
}

/**
 * Os próximos disparos (em ordem), no máximo {@link REMINDER_CAP}. `now` é injetado; `today` é
 * a data local de `now` no fuso do aparelho.
 */
export function planReminders(
  snapshot: DataSnapshot,
  now: Date,
  settings: ReminderSettings,
): PlannedReminder[] {
  const today = utcToLocal(now, settings.timeZone).date;
  const w: Window = {
    nowMs: now.getTime(),
    endMs: now.getTime() + REMINDER_WINDOW_DAYS * 24 * 60 * 60_000,
  };
  const all = [
    ...(settings.tasks ? taskReminders(snapshot, today, w, settings) : []),
    ...(settings.habits ? habitReminders(snapshot, today, w, settings) : []),
  ];
  all.sort((a, b) => a.quando.localeCompare(b.quando) || a.id.localeCompare(b.id));
  return all.slice(0, REMINDER_CAP);
}

/** Lotes de até 100 (o limite por chamada do banco). */
export function chunk<T>(items: readonly T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Assinatura estável do plano (para não republicar o que não mudou). */
export const planKey = (plan: readonly PlannedReminder[]): string => JSON.stringify(plan);
