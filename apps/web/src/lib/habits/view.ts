import { browserStorage } from '../browser-storage';
import type { StorageLike } from '../data/local-storage-repository';

/** Visões da página Hábitos: “Painel” (marcação rápida) ou “Lista” (cartões com heatmap anual). */
export type HabitsView = 'painel' | 'lista';

export const HABITS_VIEWS: readonly HabitsView[] = ['painel', 'lista'];
export const DEFAULT_HABITS_VIEW: HabitsView = 'painel';

/**
 * Chave própria, por dispositivo: fica fora do snapshot `daily:v6`, do backup e da sincronização
 * (como o tema).
 */
export const HABITS_VIEW_KEY = 'daily:habits-view';

/** Valor salvo → visão; ausente ou inválido cai no padrão. */
export const parseHabitsView = (raw: string | null | undefined): HabitsView =>
  HABITS_VIEWS.find((view) => view === raw) ?? DEFAULT_HABITS_VIEW;

export function readHabitsView(storage: StorageLike = browserStorage()): HabitsView {
  try {
    return parseHabitsView(storage.getItem(HABITS_VIEW_KEY));
  } catch {
    return DEFAULT_HABITS_VIEW;
  }
}

export function saveHabitsView(view: HabitsView, storage: StorageLike = browserStorage()): void {
  try {
    storage.setItem(HABITS_VIEW_KEY, view);
  } catch {
    /* sem armazenamento: a escolha vale só nesta sessão */
  }
}
