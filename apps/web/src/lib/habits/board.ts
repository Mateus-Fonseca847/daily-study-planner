import type { Habit } from '@daily/shared';
import { daysBetween, shiftDay } from '../dates';
import { formatLiters } from '../stats/format';
import { formatAmount, formatLongDay } from './summary';
import { canEditDay, nextHabitValue, stepFor } from './edit';
import type { HabitContext } from './context';
import { dayState, targetOn, valueOn } from './engine';

/*
 * Painel de marcação rápida (`/habitos`, visão “Painel”): todos os hábitos de uma vez, sem rolar.
 * Aqui só há contas puras; as medidas (em px) chegam já resolvidas dos tokens `--ds-board-*`.
 */

/** Quantos dias para trás o seletor do Painel alcança (hoje = 0). */
export const BOARD_MAX_DAYS_BACK = 7;
/**
 * Até quantos hábitos o Painel encolhe para caber sem rolar. Acima disso os cartões ficam no
 * tamanho confortável (nível `completo`) e a página rola normalmente, sem paginação.
 */
export const BOARD_FIT_MAX_HABITS = 12;
/** Teto de semanas do mini heatmap (meio ano): mais que isso não ajuda a marcar o dia. */
export const BOARD_MAX_WEEKS = 26;

/** Medidas do Painel em px (lidas dos tokens no navegador; fixas nos testes). */
export interface BoardMetrics {
  /** Vão entre cartões. */
  gap: number;
  /** Largura mínima e máxima de um cartão. */
  cardMinW: number;
  cardMaxW: number;
  /** Altura máxima de um cartão (telas grandes com poucos hábitos). */
  cardMaxH: number;
  /** Respiro interno e vão entre as partes do cartão. */
  cardPad: number;
  cardInnerGap: number;
  /** Altura da linha de cabeçalho (ícone, nome e chama). */
  headH: number;
  /** Linha do nome no cartão `mini` (sem respiro): nome pequeno, chama e “…”. */
  miniHeadH: number;
  /** Alvo de toque do botão de check (`--ds-touch`): nunca encolhe abaixo disso. */
  touch: number;
  /** Célula do mini heatmap: mínima, máxima e o vão. */
  heatCellMin: number;
  heatCellMax: number;
  heatGap: number;
  /** Teto de colunas da grade. */
  maxColumns: number;
}

/**
 * Como o cartão se apresenta na altura que coube:
 * `completo` (cabeçalho, mini heatmap e check), `medio` (cabeçalho e check), `mini` (linha fina
 * com o nome e o check) ou `linha` (só o check, com o nome dentro: o mínimo, o alvo de toque).
 */
export type BoardTier = 'completo' | 'medio' | 'mini' | 'linha';

export interface BoardLayout {
  columns: number;
  rows: number;
  /** Tamanho de cada cartão (px). */
  cardW: number;
  cardH: number;
  tier: BoardTier;
  /** Célula do mini heatmap (px) e quantas semanas cabem (0 fora do `completo`). */
  heatCell: number;
  weeks: number;
  /** Coube tudo sem rolar; se não, a grade usa a altura confortável e a página rola. */
  fits: boolean;
}

const TIER_RANK: Record<BoardTier, number> = { linha: 0, mini: 1, medio: 2, completo: 3 };

/** Altura fixa do cartão fora do heatmap: respiros, cabeçalho e o check. */
const chromeH = (m: BoardMetrics): number => 2 * m.cardPad + m.headH + 2 * m.cardInnerGap + m.touch;
/** Altura do mini heatmap com células de `cell` px. */
const heatH = (m: BoardMetrics, cell: number): number => 7 * cell + 6 * m.heatGap;

/** Apresentação que cabe numa altura de cartão. */
export function tierFor(cardH: number, m: BoardMetrics): BoardTier {
  if (cardH >= chromeH(m) + heatH(m, m.heatCellMin)) return 'completo';
  if (cardH >= 2 * m.cardPad + m.headH + m.cardInnerGap + m.touch) return 'medio';
  if (cardH >= m.miniHeadH + m.touch) return 'mini';
  return 'linha';
}

/** Célula e semanas do mini heatmap para um cartão `cardW × cardH` no nível `completo`. */
export function heatFor(
  cardW: number,
  cardH: number,
  m: BoardMetrics,
): { cell: number; weeks: number } {
  const room = cardH - chromeH(m);
  const cell = Math.max(m.heatCellMin, Math.min(m.heatCellMax, (room - 6 * m.heatGap) / 7));
  const inner = cardW - 2 * m.cardPad;
  const weeks = Math.floor((inner + m.heatGap) / (cell + m.heatGap));
  return { cell, weeks: Math.max(1, Math.min(BOARD_MAX_WEEKS, weeks)) };
}

function shape(columns: number, count: number, width: number, height: number, m: BoardMetrics) {
  const rows = Math.ceil(count / columns);
  const cardW = Math.min(m.cardMaxW, (width - (columns - 1) * m.gap) / columns);
  const cardH = Math.min(m.cardMaxH, (height - (rows - 1) * m.gap) / rows);
  return { columns, rows, cardW, cardH };
}

function finish(s: ReturnType<typeof shape>, fits: boolean, m: BoardMetrics): BoardLayout {
  const tier = tierFor(s.cardH, m);
  const heat = tier === 'completo' ? heatFor(s.cardW, s.cardH, m) : { cell: 0, weeks: 0 };
  return { ...s, tier, heatCell: heat.cell, weeks: heat.weeks, fits };
}

/**
 * Grade do Painel para `habits` hábitos mais o cartão “+”, numa área `width × height` (px).
 * Entre as colunas possíveis (cartão ≥ largura mínima, até `maxColumns`) que cabem sem rolar
 * (cartão ≥ alvo de toque), prefere a apresentação mais rica, depois o cartão maior, depois mais
 * colunas. Sem nenhuma que caiba, ou com mais de `BOARD_FIT_MAX_HABITS` hábitos, usa o máximo de
 * colunas com a altura confortável e a página rola (sem paginação).
 */
export function boardLayout(
  habits: number,
  width: number,
  height: number,
  m: BoardMetrics,
): BoardLayout {
  const n = Math.max(0, habits) + 1;
  const widest = Math.max(
    1,
    Math.min(m.maxColumns, n, Math.floor((width + m.gap) / (m.cardMinW + m.gap))),
  );

  let best: { s: ReturnType<typeof shape>; rank: number; area: number } | null = null;
  for (let columns = 1; habits <= BOARD_FIT_MAX_HABITS && columns <= widest; columns += 1) {
    const s = shape(columns, n, width, height, m);
    if (s.cardH < m.touch) continue;
    const rank = TIER_RANK[tierFor(s.cardH, m)];
    const area = s.cardW * s.cardH;
    if (!best || rank > best.rank || (rank === best.rank && area >= best.area)) {
      best = { s, rank, area };
    }
  }
  if (best) return finish(best.s, true, m);

  const s = shape(widest, n, width, Number.POSITIVE_INFINITY, m);
  const comfortable = chromeH(m) + heatH(m, m.heatCellMax);
  return finish({ ...s, cardH: Math.min(m.cardMaxH, comfortable) }, false, m);
}

/** Converte um comprimento de token (`1.5rem`, `24px`, `6`) em px. */
export function lengthToPx(value: string, rootFontPx: number): number {
  const text = value.trim();
  const number = Number.parseFloat(text);
  if (!Number.isFinite(number)) return 0;
  if (text.endsWith('rem')) return number * rootFontPx;
  return number;
}

/* ----------------------------------------------------------------------------------------- */

/**
 * Estado do botão de check de um cartão no dia escolhido:
 * - `marcar`: agendado e ainda não cumprido (manual de check);
 * - `somar`: quantidade manual ou água, ainda abaixo da meta (o botão soma um passo);
 * - `feito`: cumprido (clicar desmarca nos manuais; na água continua somando);
 * - `descanso`: dia de descanso (clicar marca como feito, que conta como cumprido);
 * - `nao-agendado`: fora da agenda (discreto, sem ação: a regra atual não conta esse dia);
 * - `automatico`: foco, calculado sozinho (sem ação).
 */
export type BoardActionKind =
  'marcar' | 'somar' | 'feito' | 'descanso' | 'nao-agendado' | 'automatico';

export interface BoardAction {
  kind: BoardActionKind;
  /** Cumprido (descanso não conta aqui: só a meta). */
  done: boolean;
  /** Valor e meta do dia (quantidade e fontes automáticas). */
  progress: { value: number; target: number } | null;
  /** Quanto o clique soma (`somar`; e na água sempre que der para editar). */
  step: number | null;
  /** Próximo valor gravado ao clicar (hábitos manuais); `null` quando não é um registro manual. */
  next: number | null;
  /** O clique faz algo. */
  enabled: boolean;
}

/** Estado do botão de check (`cupMl` = copo padrão da água). */
export function boardAction(
  habit: Habit,
  date: string,
  ctx: HabitContext,
  cupMl: number,
): BoardAction {
  const state = dayState(habit, date, ctx);
  const value = valueOn(habit, date, ctx);
  const target = targetOn(habit, date);
  const done = state === 'feito';
  const progress = habit.type === 'quantidade' ? { value, target } : null;

  if (state === 'nao-agendado' || state === 'futuro') {
    return { kind: 'nao-agendado', done: false, progress, step: null, next: null, enabled: false };
  }

  if (habit.source === 'agua') {
    // A água soma o copo padrão (sempre: passar da meta é permitido); `useWaterDay` grava e
    // valida o limite de dias editáveis.
    const kind = done ? 'feito' : state === 'descanso' ? 'descanso' : 'somar';
    return { kind, done, progress, step: cupMl, next: null, enabled: true };
  }
  if (habit.source !== 'manual') {
    return {
      kind: done ? 'feito' : 'automatico',
      done,
      progress,
      step: null,
      next: null,
      enabled: false,
    };
  }

  const enabled = canEditDay(habit, date, ctx.today);
  const next = nextHabitValue(habit, value, target);
  if (done) return { kind: 'feito', done, progress, step: null, next, enabled };
  if (state === 'descanso') {
    // Cumprir num descanso conta como feito: o clique registra a meta de uma vez.
    return { kind: 'descanso', done, progress, step: null, next: target, enabled };
  }
  if (habit.type === 'quantidade') {
    return { kind: 'somar', done, progress, step: stepFor(target), next, enabled };
  }
  return { kind: 'marcar', done, progress, step: null, next, enabled };
}

export interface BoardSummary {
  /** Cumpridos ou em descanso (descanso conta como cumprido). */
  done: number;
  /** Agendados no dia (inclui os de descanso). */
  total: number;
  /** Tudo cumprido (e havia algo agendado). */
  complete: boolean;
}

/** “X de Y feitos” no dia escolhido, só dos hábitos ativos. */
export function boardSummary(
  habits: readonly Habit[],
  date: string,
  ctx: HabitContext,
): BoardSummary {
  let done = 0;
  let total = 0;
  for (const habit of habits) {
    if (habit.archivedAt !== null) continue;
    const state = dayState(habit, date, ctx);
    if (state === 'nao-agendado' || state === 'futuro') continue;
    total += 1;
    if (state === 'feito' || state === 'descanso') done += 1;
  }
  return { done, total, complete: total > 0 && done === total };
}

/** Dias do seletor: de hoje até `BOARD_MAX_DAYS_BACK` dias atrás. */
export const boardDays = (today: string): string[] =>
  Array.from({ length: BOARD_MAX_DAYS_BACK + 1 }, (_, back) => shiftDay(today, -back));

/** Rótulo curto de um dia do seletor: “Hoje”, “Ontem”, “Anteontem” ou `null` (usa a data). */
export function relativeDayLabel(back: number): string | null {
  return ['Hoje', 'Ontem', 'Anteontem'][back] ?? null;
}

/** Datas do mini heatmap: as últimas `weeks` semanas (domingo a sábado) até a semana de `today`. */
export function boardWeeks(today: string, weeks: number, weekStartOf: (d: string) => string) {
  const last = weekStartOf(today);
  return Array.from({ length: Math.max(0, weeks) }, (_, i) => {
    const start = shiftDay(last, -7 * (weeks - 1 - i));
    return Array.from({ length: 7 }, (_, d) => shiftDay(start, d));
  });
}

/** Progresso do dia: “1,5 de 3 L” (água), “20 de 30 min”, “2 de 3”. */
export function progressText(habit: Habit, progress: { value: number; target: number }): string {
  if (habit.source === 'agua') {
    return `${formatLiters(progress.value).replace(/\s*L$/, '')} de ${formatLiters(progress.target)}`;
  }
  return `${formatAmount(progress.value, '')} de ${formatAmount(progress.target, habit.unit)}`;
}

/** Quantos dias `date` fica antes de `today` (0 = hoje). */
export const daysBack = (date: string, today: string): number => daysBetween(date, today);

/** “hoje”, “ontem”, “anteontem” ou “em qui., 3 de dez.” (para frases e rótulos acessíveis). */
export function dayPhrase(date: string, today: string): string {
  const relative = relativeDayLabel(daysBack(date, today));
  return relative ? relative.toLowerCase() : `em ${formatLongDay(date)}`;
}
