import { browserStorage } from '../browser-storage';
import type { LinkedChallenge } from './checkins';

/**
 * Vínculos do PRÓPRIO usuário (desafio → hábito deste aparelho) e o último estado de registro
 * enviado por dia. É dado da própria pessoa, mas fica fora do `daily:v6`, do backup e da
 * sincronização (o hábito vinculado é um rótulo no servidor); some ao sair da conta.
 */
export interface LinksFile {
  links: Record<string, Omit<LinkedChallenge, 'id'>>;
  sent: Record<string, boolean>;
}

export const linksKey = (userId: string) => `daily:challenges:${userId}`;
const EMPTY: LinksFile = { links: {}, sent: {} };

export function readLinks(userId: string): LinksFile {
  try {
    const raw = browserStorage().getItem(linksKey(userId));
    if (!raw) return { links: {}, sent: {} };
    const value = JSON.parse(raw) as Partial<LinksFile>;
    return {
      links: value.links && typeof value.links === 'object' ? value.links : {},
      sent: value.sent && typeof value.sent === 'object' ? value.sent : {},
    };
  } catch {
    return { ...EMPTY };
  }
}

export function writeLinks(userId: string, file: LinksFile): void {
  try {
    browserStorage().setItem(linksKey(userId), JSON.stringify(file));
  } catch {
    /* sem armazenamento: só não guarda */
  }
}

export function forgetLinks(userId: string): void {
  try {
    browserStorage().removeItem(linksKey(userId));
  } catch {
    /* ignore */
  }
}

/** Guarda só os registros recentes (a janela é de 3 dias; 10 bastam com folga). */
export function pruneSent(
  sent: Record<string, boolean>,
  oldestDay: string,
): Record<string, boolean> {
  return Object.fromEntries(Object.entries(sent).filter(([k]) => k.slice(-10) >= oldestDay));
}
