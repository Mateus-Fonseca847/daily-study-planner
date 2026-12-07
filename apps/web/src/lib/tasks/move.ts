/**
 * Mover um compromisso de lugar (arrastar no calendário ou “Mover para…”): contas puras de data e
 * hora, testadas em `move.test.ts`. As contas são em **hora de parede** (o que o relógio mostra),
 * sem passar pelo fuso: um compromisso das 02:30 continua às 02:30 num dia de horário de verão.
 */

/** Encaixe da grade de horas ao soltar (minutos). */
export const SNAP_MINUTES = 15;
/** Último início possível num dia (23:45 com o encaixe de 15 min). */
export const LAST_START_MIN = 24 * 60 - SNAP_MINUTES;

const pad = (n: number) => String(n).padStart(2, '0');

/** Minutos de parede desde 1970 de um ISO local (`aaaa-mm-ddTHH:mm[:ss]`), sem fuso. */
export function wallMinutes(iso: string): number {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7)) - 1;
  const d = Number(iso.slice(8, 10));
  const h = Number(iso.slice(11, 13) || 0);
  const min = Number(iso.slice(14, 16) || 0);
  return Date.UTC(y, m, d, h, min) / 60_000;
}

/** ISO local (`aaaa-mm-ddTHH:mm:ss`) a partir de minutos de parede. */
export function isoFromWall(minutes: number): string {
  const date = new Date(minutes * 60_000);
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:00`
  );
}

/** Minutos do dia (`HH:mm` de um ISO local). */
export const minuteOfDay = (iso: string): number =>
  Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));

/** `HH:mm` a partir de minutos do dia. */
export const formatHm = (minutes: number): string =>
  `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** Arredonda para o encaixe mais próximo e mantém o início dentro do dia (00:00–23:45). */
export function snapMinutes(minutes: number, step = SNAP_MINUTES): number {
  const snapped = Math.round(minutes / step) * step;
  return Math.min(24 * 60 - step, Math.max(0, snapped));
}

export interface DropTarget {
  /** Dia de destino (`aaaa-mm-dd`). */
  date: string;
  /** Minuto do dia em que o início cai (grade de horas). Ausente = mantém o horário. */
  minutes?: number;
}

/**
 * Novo início e término ao soltar: muda o dia (e a hora, se o alvo tiver horário) e mantém a
 * duração em hora de parede.
 */
export function movedRange(
  event: { start: string; end: string },
  target: DropTarget,
): { start: string; end: string } {
  const duration = Math.max(0, wallMinutes(event.end) - wallMinutes(event.start));
  const minutes = target.minutes ?? minuteOfDay(event.start);
  const start = wallMinutes(`${target.date}T00:00`) + minutes;
  return { start: isoFromWall(start), end: isoFromWall(start + duration) };
}

/** O destino é o mesmo lugar (soltar ali não faz nada)? */
export const isSamePlace = (event: { start: string }, target: DropTarget): boolean =>
  event.start.slice(0, 10) === target.date &&
  (target.minutes === undefined || target.minutes === minuteOfDay(event.start));

/**
 * Minuto do dia (com encaixe) sob a posição vertical do ponteiro numa coluna da grade de horas.
 * `grabOffsetPx` é quanto abaixo do topo do bloco o ponteiro pegou: o topo do bloco é que vai
 * para o horário, não o ponteiro.
 */
export function minutesAtPointer(
  clientY: number,
  column: { top: number; height: number },
  range: { startHour: number; hours: number },
  grabOffsetPx = 0,
): number {
  const ratio = (clientY - grabOffsetPx - column.top) / Math.max(1, column.height);
  const raw = range.startHour * 60 + ratio * range.hours * 60;
  return snapMinutes(raw);
}
