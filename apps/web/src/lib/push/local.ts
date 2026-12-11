import { browserStorage } from '../browser-storage';
import type { StorageLike } from '../data/local-storage-repository';
import { DEFAULT_PREFS, type NotificationPrefs } from './api';

/**
 * O que este aparelho sabe do push da conta (por conta, fora do `daily:v7`, do backup e da
 * sincronização): o dispositivo ativado, a cópia das preferências (para calcular os lembretes sem
 * rede), a assinatura do último plano publicado e o “outbox” (`dirty` = falta publicar).
 */
export interface LocalPush {
  deviceId: string;
  endpoint: string;
  prefs: NotificationPrefs;
  /** `planKey` do último plano publicado com sucesso. */
  published: string | null;
  dirty: boolean;
}

export const localPushKey = (userId: string): string => `daily:push:${userId}`;

export function readLocalPush(
  userId: string,
  storage: StorageLike = browserStorage(),
): LocalPush | null {
  try {
    const raw = storage.getItem(localPushKey(userId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<LocalPush>;
    if (typeof v.deviceId !== 'string' || typeof v.endpoint !== 'string') return null;
    return {
      deviceId: v.deviceId,
      endpoint: v.endpoint,
      prefs: { ...DEFAULT_PREFS, ...(v.prefs ?? {}) },
      published: typeof v.published === 'string' ? v.published : null,
      dirty: v.dirty === true,
    };
  } catch {
    return null;
  }
}

export function writeLocalPush(
  userId: string,
  value: LocalPush | null,
  storage: StorageLike = browserStorage(),
): void {
  try {
    if (value) storage.setItem(localPushKey(userId), JSON.stringify(value));
    else storage.removeItem(localPushKey(userId));
  } catch {
    /* sem armazenamento: o app pede para ativar de novo */
  }
}

export function patchLocalPush(
  userId: string,
  patch: Partial<LocalPush>,
  storage: StorageLike = browserStorage(),
): LocalPush | null {
  const current = readLocalPush(userId, storage);
  if (!current) return null;
  const next = { ...current, ...patch };
  writeLocalPush(userId, next, storage);
  return next;
}
