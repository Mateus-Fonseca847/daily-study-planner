import type { SupabaseClient } from '@supabase/supabase-js';
import type { InviteSnapshot, NotificationType } from '@daily/shared';
import { ensureOk, SocialError } from '../social/errors';
import type { Person } from '../social/friends-repository';
import { call } from '../social/repository';

/**
 * Caixa de entrada e convites sobre o Supabase. Tudo passa pelas funções `notificacoes_*` e
 * `convite*` (o cliente não escreve nas tabelas): elas checam `auth.uid()`, os limites e as regras
 * de amizade e bloqueio. O que vem de outras pessoas fica só em memória.
 */

/** Estado de um convite como ESTA pessoa o vê (quem convidou nunca vê `recusado`). */
export type VisibleInviteState = 'pendente' | 'aceito' | 'recusado' | 'cancelado' | 'expirado';

export interface InboxInvite {
  id: string;
  state: VisibleInviteState;
  snapshot: InviteSnapshot;
}

export interface InboxItem {
  id: number;
  type: NotificationType;
  createdAt: string;
  read: boolean;
  person: Person;
  /** Só em `amizade_pedido`: o pedido e se ainda dá para responder. */
  request?: { id: number; pending: boolean };
  /** Só em `convite_evento` e `convite_aceito`. */
  invite?: InboxInvite;
}

export interface InboxPage {
  items: InboxItem[];
  hasMore: boolean;
  /** Para a próxima página (`null` = acabou). */
  cursor: number | null;
}

export interface SentInvite {
  id: string;
  /** `null` se a pessoa não é mais alcançável. */
  to: Person | null;
  snapshot: InviteSnapshot;
  state: VisibleInviteState;
  createdAt: string;
  expiresAt: string;
}

export interface ReceivedInvite {
  id: string;
  from: Person;
  snapshot: InviteSnapshot;
  state: 'pendente' | 'aceito';
  createdAt: string;
  expiresAt: string;
}

/** Um aceite que ainda precisa virar evento na agenda deste aparelho. */
export interface AcceptedInvite {
  id: string;
  /** `null` se quem convidou não é mais alcançável. */
  from: Person | null;
  snapshot: InviteSnapshot;
}

export interface InboxPrefs {
  friendships: boolean;
  invites: boolean;
}

type Row = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const rows = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);

const personOf = (value: unknown): Person | null => {
  if (!value || typeof value !== 'object') return null;
  const r = value as Row;
  return { id: text(r.id), username: text(r.username), displayName: text(r.nome) };
};

/** O instantâneo vem do banco (já validado lá); aqui só ganha o tipo. */
const snapshotOf = (value: unknown): InviteSnapshot => (value ?? {}) as InviteSnapshot;

/** Respostas `{status, ...}`: status diferente de `ok` vira erro em pt-BR. */
function body(value: unknown): Row {
  const data = (value ?? {}) as Row;
  ensureOk(data.status);
  return data;
}

export function toInboxItem(r: Row): InboxItem | null {
  const person = personOf(r.pessoa);
  if (!person) return null;
  const item: InboxItem = {
    id: Number(r.id),
    type: text(r.tipo) as NotificationType,
    createdAt: text(r.criada_em),
    read: r.lida === true,
    person,
  };
  if (r.pedido && typeof r.pedido === 'object') {
    const p = r.pedido as Row;
    item.request = { id: Number(p.id), pending: p.pendente === true };
  }
  if (r.convite && typeof r.convite === 'object') {
    const c = r.convite as Row;
    item.invite = {
      id: text(c.id),
      state: text(c.estado) as VisibleInviteState,
      snapshot: snapshotOf(c.instantaneo),
    };
  }
  return item;
}

export function createInboxRepository(client: SupabaseClient) {
  const rpc = (fn: string, args: Row = {}) => call(() => client.rpc(fn, args));

  return {
    async list(cursor: number | null = null, limit = 30): Promise<InboxPage> {
      const data = body(await rpc('notificacoes_listar', { antes: cursor, limite: limit }));
      const items = rows(data.itens)
        .map(toInboxItem)
        .filter((i): i is InboxItem => i !== null);
      const next = typeof data.cursor === 'number' ? data.cursor : null;
      return { items, hasMore: data.mais === true, cursor: next };
    },

    /** Não lidas. Sem perfil, desativado ou suspenso: 0 (não é erro para o distintivo). */
    async countUnread(): Promise<number> {
      const data = ((await rpc('notificacoes_contar_nao_lidas')) ?? {}) as Row;
      if (data.status === 'ok') return Number(data.total) || 0;
      if (data.status === 'limite') throw new SocialError('limite');
      return 0;
    },

    async markRead(ids: number[] | null): Promise<void> {
      ensureOk(await rpc('notificacoes_marcar_lidas', { ids }));
    },

    async remove(id: number): Promise<void> {
      ensureOk(await rpc('notificacoes_apagar', { notificacao: id }));
    },

    async prefs(): Promise<InboxPrefs> {
      const data = body(await rpc('notificacoes_prefs_ler'));
      return { friendships: data.amizades !== false, invites: data.convites !== false };
    },

    async savePrefs(patch: Partial<InboxPrefs>): Promise<void> {
      ensureOk(
        await rpc('notificacoes_prefs_salvar', {
          quer_amizades: patch.friendships ?? null,
          quer_convites: patch.invites ?? null,
        }),
      );
    },

    async sendInvite(
      to: string,
      snapshot: InviteSnapshot,
      timeZone: string,
    ): Promise<{ id: string; expiresAt: string }> {
      const data = body(
        await rpc('convite_enviar', { para: to, instantaneo: snapshot, fuso: timeZone }),
      );
      return { id: text(data.id), expiresAt: text(data.expira_em) };
    },

    async cancelInvite(id: string): Promise<void> {
      ensureOk(await rpc('convite_cancelar', { convite: id }));
    },

    /** Aceitar devolve o que o aparelho precisa para criar o evento. */
    async respondInvite(id: string, accept: boolean): Promise<AcceptedInvite | null> {
      const data = body(await rpc('convite_responder', { convite: id, aceitar: accept }));
      if (!accept) return null;
      const c = (data.convite ?? {}) as Row;
      return { id: text(c.id) || id, from: personOf(c.de), snapshot: snapshotOf(c.instantaneo) };
    },

    async listInvites(): Promise<{ sent: SentInvite[]; received: ReceivedInvite[] }> {
      const data = body(await rpc('convites_listar'));
      return {
        sent: rows(data.enviados).map((r) => ({
          id: text(r.id),
          to: personOf(r.para),
          snapshot: snapshotOf(r.instantaneo),
          state: text(r.estado) as VisibleInviteState,
          createdAt: text(r.criado_em),
          expiresAt: text(r.expira_em),
        })),
        received: rows(data.recebidos).flatMap((r) => {
          const from = personOf(r.de);
          return from
            ? [
                {
                  id: text(r.id),
                  from,
                  snapshot: snapshotOf(r.instantaneo),
                  state: (text(r.estado) === 'aceito' ? 'aceito' : 'pendente') as
                    'pendente' | 'aceito',
                  createdAt: text(r.criado_em),
                  expiresAt: text(r.expira_em),
                },
              ]
            : [];
        }),
      };
    },

    async acceptedToMaterialize(): Promise<AcceptedInvite[]> {
      const data = body(await rpc('convites_aceitos_pendentes_de_materializar'));
      return rows(data.itens).map((r) => ({
        id: text(r.id),
        from: personOf(r.de),
        snapshot: snapshotOf(r.instantaneo),
      }));
    },

    async confirmMaterialized(ids: string[]): Promise<void> {
      if (ids.length === 0) return;
      ensureOk(await rpc('convites_confirmar_materializados', { convites: ids }));
    },
  };
}

export type InboxRepository = ReturnType<typeof createInboxRepository>;
