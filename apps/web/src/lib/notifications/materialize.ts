import type { StudyEvent } from '@daily/shared';
import type { Draft } from '../data/repository';
import {
  eventFromSnapshot,
  planMaterialization,
  planSentUpdates,
  sharedForAccepted,
} from './invites';
import type { AcceptedInvite, InboxRepository } from './repository';

/**
 * Efeitos da materialização: o SERVIDOR nunca escreve na agenda de ninguém. Quem aceitou cria o
 * evento no próprio aparelho (idempotente por `conviteId`) e depois confirma ao servidor; se o
 * app fechar no meio, `convites_aceitos_pendentes_de_materializar` traz de volta o que faltou.
 * Tudo injetável para os testes.
 */
export interface MaterializeDeps {
  repo: Pick<InboxRepository, 'acceptedToMaterialize' | 'confirmMaterialized' | 'listInvites'>;
  events(): readonly StudyEvent[];
  createEvent(draft: Draft<StudyEvent>): StudyEvent | undefined;
  updateEvent(event: StudyEvent): void;
  now(): Date;
}

/**
 * Cria os eventos que faltam e confirma TODOS os que já existem localmente (os recém-criados e
 * os que outra chamada já tinha criado). Devolve os ids confirmados. Se a confirmação falhar, os
 * eventos ficam (e a próxima recuperação não os duplica).
 */
export async function materialize(
  deps: MaterializeDeps,
  accepted: readonly AcceptedInvite[],
): Promise<string[]> {
  const plan = planMaterialization(deps.events(), accepted);
  const done = [...plan.existing];
  for (const item of plan.create) {
    const created = deps.createEvent(
      eventFromSnapshot(item.snapshot, sharedForAccepted(item), deps.now()),
    );
    if (created) done.push(item.id);
  }
  if (done.length > 0) await deps.repo.confirmMaterialized(done);
  return done;
}

/** Recuperação ao abrir o app: aceites que ainda não viraram evento neste aparelho. */
export async function recoverAccepted(deps: MaterializeDeps): Promise<string[]> {
  const accepted = await deps.repo.acceptedToMaterialize();
  return accepted.length > 0 ? materialize(deps, accepted) : [];
}

/** Quem convidou: atualiza “Aguardando / Com @amigo” pelo estado dos convites enviados. */
export async function refreshSentInvites(deps: MaterializeDeps): Promise<number> {
  const { sent } = await deps.repo.listInvites();
  const updates = planSentUpdates(deps.events(), sent);
  const byId = new Map(deps.events().map((e) => [e.id, e]));
  for (const update of updates) {
    const event = byId.get(update.eventId);
    if (event) deps.updateEvent({ ...event, compartilhado: update.next });
  }
  return updates.length;
}
