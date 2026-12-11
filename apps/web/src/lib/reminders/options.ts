import { EVENT_REMINDER_MAX, type EventReminder } from '@daily/shared';

/**
 * Opções de lembrete do painel de tarefa (puro). Compromisso com hora: minutos antes. Dia
 * inteiro (prazo 23:59 ou meia-noite): dias antes, na hora escolhida em Preferências.
 */
export interface ReminderOption {
  beforeMin: number;
  label: string;
}

const TIMED: ReminderOption[] = [
  { beforeMin: 0, label: 'Na hora' },
  { beforeMin: 10, label: '10 min antes' },
  { beforeMin: 30, label: '30 min antes' },
  { beforeMin: 60, label: '1 h antes' },
  { beforeMin: 1440, label: '1 dia antes' },
];

const ALL_DAY: ReminderOption[] = [
  { beforeMin: 0, label: 'No dia' },
  { beforeMin: 1440, label: '1 dia antes' },
  { beforeMin: 2880, label: '2 dias antes' },
  { beforeMin: 10080, label: '1 semana antes' },
];

export const reminderOptions = (allDay: boolean): ReminderOption[] => (allDay ? ALL_DAY : TIMED);

/** Liga/desliga uma opção (no máximo 3, em ordem crescente, sem repetir). */
export function toggleReminder(
  current: readonly EventReminder[],
  beforeMin: number,
): EventReminder[] {
  const has = current.some((r) => r.beforeMin === beforeMin);
  if (has) return current.filter((r) => r.beforeMin !== beforeMin);
  if (current.length >= EVENT_REMINDER_MAX) return [...current];
  return [...current, { beforeMin }].sort((a, b) => a.beforeMin - b.beforeMin);
}

/** Texto de um lembrete fora das opções (dado vindo de outro aparelho). */
export function reminderLabel(beforeMin: number, allDay: boolean): string {
  const known = reminderOptions(allDay).find((o) => o.beforeMin === beforeMin);
  if (known) return known.label;
  if (beforeMin % 1440 === 0) return `${beforeMin / 1440} dias antes`;
  if (beforeMin % 60 === 0) return `${beforeMin / 60} h antes`;
  return `${beforeMin} min antes`;
}
