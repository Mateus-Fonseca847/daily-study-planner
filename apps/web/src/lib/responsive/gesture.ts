/**
 * Lógica pura dos gestos de arrastar (testada em `gesture.test.ts`). Os componentes só leem os
 * eventos de ponteiro e chamam estas funções.
 */

/** Distância mínima (px) para um deslize horizontal contar como troca de período. */
export const SWIPE_MIN_DISTANCE_PX = 56;
/** Velocidade mínima (px/ms) que dispensa a distância mínima, com um deslocamento curto. */
export const SWIPE_MIN_VELOCITY = 0.5;
/** Deslocamento mínimo (px) para a velocidade valer. */
export const SWIPE_FLICK_MIN_DISTANCE_PX = 24;
/** Quanto a direção precisa dominar o eixo vertical (evita conflitar com a rolagem). */
export const SWIPE_DOMINANCE = 1.6;
/** Duração máxima (ms) de um deslize; mais longo que isso é segurar, não deslizar. */
export const SWIPE_MAX_MS = 600;
/** Com o mouse o arrasto costuma ser mais lento: o limite é maior. */
export const SWIPE_MOUSE_MAX_MS = 1200;
/** Distância (px) em que o gesto ainda pode virar rolagem e não deve ser tratado. */
export const GESTURE_SLOP_PX = 10;

export type SwipeDirection = 'left' | 'right' | null;

interface Delta {
  dx: number;
  dy: number;
  /** Duração do gesto em ms. */
  dtMs: number;
}

/**
 * Deslize horizontal: o dedo foi mais para os lados que para cima/baixo e passou da distância (ou
 * foi um "flick" rápido). `left` = dedo para a esquerda (avança), `right` = para a direita (volta).
 */
export function swipeDirection(
  { dx, dy, dtMs }: Delta,
  maxMs: number = SWIPE_MAX_MS,
): SwipeDirection {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (dtMs > maxMs) return null;
  if (ax < SWIPE_FLICK_MIN_DISTANCE_PX) return null;
  if (ax < ay * SWIPE_DOMINANCE) return null;
  const velocity = ax / Math.max(dtMs, 1);
  if (ax < SWIPE_MIN_DISTANCE_PX && velocity < SWIPE_MIN_VELOCITY) return null;
  return dx < 0 ? 'left' : 'right';
}

/** O gesto já se decidiu pelo eixo horizontal (a partir daí a página não deve rolar na vertical)? */
export function isHorizontalIntent(dx: number, dy: number): boolean {
  const ax = Math.abs(dx);
  return ax > GESTURE_SLOP_PX && ax > Math.abs(dy) * SWIPE_DOMINANCE;
}

/** Distância (px) de arrasto para baixo que fecha um sheet. */
export const SHEET_CLOSE_DISTANCE_PX = 96;
/** Velocidade (px/ms) de arrasto para baixo que fecha um sheet mesmo com pouca distância. */
export const SHEET_CLOSE_VELOCITY = 0.6;

/** Arrastar a alça do sheet para baixo o fecha (distância ou velocidade); para cima não faz nada. */
export function shouldCloseSheet({ dy, dtMs }: Pick<Delta, 'dy' | 'dtMs'>): boolean {
  if (dy <= 0) return false;
  return (
    dy >= SHEET_CLOSE_DISTANCE_PX ||
    (dy > GESTURE_SLOP_PX * 2 && dy / Math.max(dtMs, 1) >= SHEET_CLOSE_VELOCITY)
  );
}

/** Tempo (ms) que o dedo precisa ficar parado para um toque longo. */
export const LONG_PRESS_MS = 450;
/** Quanto o dedo pode se mexer (px) antes de o toque longo ser cancelado (era rolagem). */
export const LONG_PRESS_MOVE_PX = 8;

/** O dedo se mexeu demais para ainda ser um toque longo? */
export const exceedsLongPressMove = (dx: number, dy: number): boolean =>
  Math.hypot(dx, dy) > LONG_PRESS_MOVE_PX;

/* Arrastar chips no calendário (Parte 1 do Prompt 17). */

/** Mouse: o arrastar começa depois deste deslocamento (px); antes disso é clique. */
export const DRAG_START_PX = 5;
/** Toque: segurar este tempo (ms) parado inicia o arrastar (o toque simples rola a tela). */
export const DRAG_LONG_PRESS_MS = 350;
/** Faixa (px) junto às bordas laterais do calendário que troca de período. */
export const EDGE_ZONE_PX = 32;
/** Tempo (ms) parado sobre a borda até trocar de período (e entre uma troca e outra). */
export const EDGE_HOLD_MS = 700;
/** Faixa (px) junto às bordas de uma área que rola em que a rolagem automática age. */
export const AUTOSCROLL_ZONE_PX = 48;
/** Passo máximo (px por quadro) da rolagem automática, colado na borda. */
export const AUTOSCROLL_MAX_PX = 16;

/** Mouse: já andou o bastante para ser arrastar? */
export const exceedsDragStart = (dx: number, dy: number): boolean =>
  Math.hypot(dx, dy) >= DRAG_START_PX;

/**
 * O ponteiro está numa borda lateral do calendário? −1 = esquerda (período anterior), 1 = direita
 * (seguinte), 0 = não. Conta a faixa por dentro e também um pouco por fora (o dedo passa da borda).
 */
export function edgeSide(
  x: number,
  y: number,
  rect: { left: number; right: number; top: number; bottom: number },
): -1 | 0 | 1 {
  if (y < rect.top || y > rect.bottom) return 0;
  if (x <= rect.left + EDGE_ZONE_PX && x >= rect.left - EDGE_ZONE_PX) return -1;
  if (x >= rect.right - EDGE_ZONE_PX && x <= rect.right + EDGE_ZONE_PX) return 1;
  return 0;
}

/**
 * Passo da rolagem automática (px, negativo = para o início) para a posição `pos` numa área de
 * `start` a `end`: cresce até {@link AUTOSCROLL_MAX_PX} perto da borda; 0 no meio.
 */
export function autoScrollStep(pos: number, start: number, end: number): number {
  if (end - start < AUTOSCROLL_ZONE_PX * 3) return 0;
  const ramp = (distance: number) =>
    Math.ceil(AUTOSCROLL_MAX_PX * Math.min(1, 1 - Math.max(0, distance) / AUTOSCROLL_ZONE_PX));
  if (pos < start + AUTOSCROLL_ZONE_PX) return -ramp(pos - start);
  if (pos > end - AUTOSCROLL_ZONE_PX) return ramp(end - pos);
  return 0;
}

/* Rolagem horizontal do trackpad troca de período (Parte 3 do Prompt 17). */

/** Deslocamento horizontal acumulado (px) que troca de período. */
export const WHEEL_SWIPE_PX = 80;
/** Pausa (ms) sem rolagem que encerra o gesto (só então outro pode trocar de novo). */
export const WHEEL_QUIET_MS = 250;

export interface WheelState {
  /** Horizontal acumulado no gesto atual. */
  acc: number;
  /** Último evento (ms). */
  lastT: number;
  /** O gesto atual já trocou de período (o resto dele é ignorado). */
  fired: boolean;
}

export const WHEEL_IDLE: WheelState = { acc: 0, lastT: Number.NEGATIVE_INFINITY, fired: false };

/**
 * Um evento de rolagem do trackpad: só o horizontal predominante conta; troca de período uma vez
 * por gesto (o “debounce” é a pausa de {@link WHEEL_QUIET_MS}), para não pular vários de uma vez.
 * `fire` = 1 (dedos para a esquerda, `deltaX > 0`: próximo), −1 (anterior) ou 0.
 */
export function wheelStep(
  state: WheelState,
  { dx, dy, t }: { dx: number; dy: number; t: number },
): { state: WheelState; fire: -1 | 0 | 1 } {
  const fresh = t - state.lastT > WHEEL_QUIET_MS;
  const base: WheelState = fresh ? { ...WHEEL_IDLE, lastT: t } : { ...state, lastT: t };
  if (Math.abs(dx) <= Math.abs(dy) * SWIPE_DOMINANCE || base.fired) return { state: base, fire: 0 };
  const acc = base.acc + dx;
  if (Math.abs(acc) < WHEEL_SWIPE_PX) return { state: { ...base, acc }, fire: 0 };
  return { state: { acc: 0, lastT: t, fired: true }, fire: acc > 0 ? 1 : -1 };
}
