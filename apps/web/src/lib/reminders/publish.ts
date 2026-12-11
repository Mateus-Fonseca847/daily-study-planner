import type { DataSnapshot } from '@daily/shared';
import type { StorageLike } from '../data/local-storage-repository';
import { PushError, type PushApi } from '../push/api';
import { patchLocalPush, readLocalPush, writeLocalPush } from '../push/local';
import { chunk, planKey, planReminders, type PlannedReminder } from './plan';

/** Envia o plano em lotes de 100 (uma “geração”); a última chamada apaga os órfãos. */
export async function publishPlan(
  api: PushApi,
  plan: readonly PlannedReminder[],
  newId: () => string = () => crypto.randomUUID(),
): Promise<void> {
  const geracao = newId();
  const batches = plan.length === 0 ? [[]] : chunk(plan);
  for (let i = 0; i < batches.length; i += 1) {
    await api.sync({ geracao, final: i === batches.length - 1, itens: batches[i]! });
  }
}

export interface PublishInput {
  api: PushApi;
  userId: string;
  snapshot: DataSnapshot;
  now: Date;
  timeZone: string;
  storage: StorageLike;
  /** Publica mesmo que o plano não tenha mudado (ao ativar, ao mudar as preferências). */
  force?: boolean;
}

export type PublishOutcome =
  /** Este aparelho não está ativado: nenhuma requisição. */
  | 'inativo'
  | 'sem_mudanca'
  | 'publicado'
  /** O dispositivo foi removido em outro lugar: este deixa de publicar. */
  | 'desativado'
  | 'indisponivel'
  /** Ficou no outbox (`dirty`); tentar de novo mais tarde. */
  | 'falhou';

/** Uma publicação: calcula o plano e sobe se mudou (ou se ficou pendente). */
export async function publishOnce(input: PublishInput): Promise<PublishOutcome> {
  const { api, userId, storage } = input;
  const local = readLocalPush(userId, storage);
  if (!local) return 'inativo';
  const plan = planReminders(input.snapshot, input.now, {
    tasks: local.prefs.tasks,
    habits: local.prefs.habits,
    showTitle: local.prefs.showTitle,
    allDayTime: local.prefs.allDayTime,
    timeZone: input.timeZone,
  });
  const key = planKey(plan);
  if (!input.force && !local.dirty && local.published === key) return 'sem_mudanca';
  patchLocalPush(userId, { dirty: true }, storage);
  try {
    await publishPlan(api, plan);
    patchLocalPush(userId, { published: key, dirty: false }, storage);
    return 'publicado';
  } catch (error) {
    if (error instanceof PushError && error.kind === 'sem_dispositivo') {
      writeLocalPush(userId, null, storage);
      return 'desativado';
    }
    if (error instanceof PushError && error.kind === 'indisponivel') return 'indisponivel';
    return 'falhou';
  }
}
