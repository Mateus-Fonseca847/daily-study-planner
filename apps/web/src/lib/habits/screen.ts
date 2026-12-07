import type { PaletteColor } from '@daily/shared';
import { PICKER_COLORS } from '../palette';
import type { Level } from './engine';
import type { HabitFormState } from './form';

/**
 * Regras puras da tela do hábito (criar, ver, editar): alterações não salvas, o padrão de exemplo
 * da pré-visualização e a fileira curta de cores.
 */

/** Houve alteração em algum campo? (dias da semana em qualquer ordem contam como iguais) */
export function formChanged(initial: HabitFormState, current: HabitFormState): boolean {
  const keys = Object.keys(initial) as (keyof HabitFormState)[];
  return keys.some((key) => {
    const a = initial[key];
    const b = current[key];
    if (Array.isArray(a) && Array.isArray(b)) {
      return a.length !== b.length || [...a].sort().join() !== [...b].sort().join();
    }
    return a !== b;
  });
}

/** Semanas da pré-visualização (7 linhas × semanas). */
export const PREVIEW_WEEKS = 20;

/**
 * Padrão de exemplo de um hábito novo: determinístico (sem sorteio, igual em todo render e teste),
 * mais denso nas semanas recentes, para a cor escolhida aparecer em vários níveis.
 */
export function samplePreview(weeks: number = PREVIEW_WEEKS): Level[][] {
  return Array.from({ length: Math.max(0, weeks) }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const wave = (w * 7 + d * 3 + ((w * d) % 5)) % 9;
      const recent = w / Math.max(1, weeks - 1); // 0 (antiga) a 1 (atual)
      const level = Math.round(((wave / 8) * 0.6 + recent * 0.4) * 4);
      return Math.min(4, Math.max(0, level)) as Level;
    }),
  );
}

/** Cores da fileira curta (o resto fica na paleta completa). */
export const QUICK_COLORS: readonly PaletteColor[] = [
  'vermelho',
  'amarelo',
  'verde',
  'azul',
  'fucsia',
];

/** A fileira sempre mostra a cor escolhida: se ela não está entre as curtas, entra no lugar da última. */
export function quickColors(selected: string): PaletteColor[] {
  const list = [...QUICK_COLORS];
  const known = PICKER_COLORS.find((c) => c === selected);
  if (known && !list.includes(known)) list[list.length - 1] = known;
  return list;
}

/** Setas na fileira de cores (radiogroup): ← → andam, Home/End vão às pontas, com volta. */
export function nextQuickIndex(index: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}
