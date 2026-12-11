import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  CalendarCheck,
  CalendarPlus,
  CheckCheck,
  Circle,
  Loader2,
  Trash2,
  TriangleAlert,
  UserCheck,
  UserPlus,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { PageShell } from '../../components/layout/PageShell';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { appNow } from '../../lib/fixture';
import { cn } from '../../lib/cn';
import { useInbox } from '../../lib/notifications/inbox-store';
import {
  calendarLink,
  GROUP_TITLE,
  groupItems,
  itemText,
  itemTime,
  snapshotWhen,
} from '../../lib/notifications/present';
import type { InboxItem } from '../../lib/notifications/repository';
import { useToasts } from '../../lib/toast-store';
import { ChallengeInvites } from '../challenges/ChallengeInvites';
import { friendlyError, FriendsGate, useFriendsGate } from '../friends/FriendsGate';

/** Sem rede, a caixa de entrada não abre (os avisos só existem no servidor). */
export const OFFLINE_INBOX = 'Notificações exigem internet.';

const toast = (message: string) => useToasts.getState().push({ message });
const failed = (e: unknown) => toast(friendlyError(e));

const ICON: Record<InboxItem['type'], LucideIcon> = {
  amizade_pedido: UserPlus,
  amizade_aceita: UserCheck,
  convite_evento: CalendarPlus,
  convite_aceito: CalendarCheck,
};

function ItemActions({ item }: { item: InboxItem }) {
  const navigate = useNavigate();
  const respondFriend = useInbox((s) => s.respondFriend);
  const respondInvite = useInbox((s) => s.respondInvite);
  const who = `@${item.person.username}`;

  if (item.type === 'amizade_pedido' && item.request?.pending) {
    return (
      <>
        <Button
          aria-label={`Aceitar o pedido de ${who}`}
          onClick={() =>
            respondFriend(item, true)
              .then(() => toast(`Agora você e ${who} são amigos`))
              .catch(failed)
          }
        >
          Aceitar
        </Button>
        <Button
          variant="secondary"
          aria-label={`Recusar o pedido de ${who}`}
          onClick={() => respondFriend(item, false).catch(failed)}
        >
          Recusar
        </Button>
      </>
    );
  }
  const invite = item.invite;
  if (item.type === 'convite_evento' && invite?.state === 'pendente') {
    return (
      <>
        <Button
          aria-label={`Aceitar o convite de ${who}`}
          onClick={() =>
            respondInvite(item, true)
              .then(() => toast(`“${invite.snapshot.titulo}” entrou na sua agenda`))
              .catch(failed)
          }
        >
          Aceitar
        </Button>
        <Button
          variant="secondary"
          aria-label={`Recusar o convite de ${who}`}
          onClick={() => respondInvite(item, false).catch(failed)}
        >
          Recusar
        </Button>
      </>
    );
  }
  if (invite && invite.state === 'aceito') {
    return (
      <Button variant="secondary" onClick={() => navigate(calendarLink(invite.snapshot))}>
        Abrir no calendário
      </Button>
    );
  }
  return null;
}

function Row({ item, now }: { item: InboxItem; now: Date }) {
  const remove = useInbox((s) => s.remove);
  const Icon = ICON[item.type];
  const who = `@${item.person.username}`;
  return (
    <li
      data-unread={item.read ? undefined : 'true'}
      className={cn(
        'flex flex-wrap items-start gap-x-3 gap-y-2 border-b-hair py-3 last:border-b-0',
        !item.read && 'bg-accent-soft -mx-inset px-inset rounded-md',
      )}
    >
      <span
        aria-hidden
        className="mt-0.5 inline-flex size-avatar-md shrink-0 items-center justify-center rounded-full bg-surface text-soft"
      >
        <Icon strokeWidth={1.5} className="size-icon" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('text-md text-fg', !item.read && 'font-semibold')}>
          {!item.read && (
            <span className="mr-2 inline-flex items-center gap-1 align-middle text-xs font-semibold uppercase text-accent-ink">
              <Circle aria-hidden strokeWidth={0} className="size-dot fill-current" />
              Nova
            </span>
          )}
          <span className="font-semibold">{who}</span> {itemText(item)}
        </p>
        <p className="text-sm text-muted">
          {item.invite ? `${snapshotWhen(item.invite.snapshot)} · ` : ''}
          {itemTime(item.createdAt, now)}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2 phone:basis-full phone:justify-end">
        <ItemActions item={item} />
        <Button
          variant="icon"
          size="xs"
          aria-label={`Apagar a notificação de ${who}`}
          onClick={() => remove(item).catch(failed)}
        >
          <Trash2 aria-hidden strokeWidth={1.5} className="size-icon-sm" />
        </Button>
      </div>
    </li>
  );
}

function InboxContent() {
  const phase = useInbox((s) => s.phase);
  const items = useInbox((s) => s.items);
  const error = useInbox((s) => s.error);
  const hasMore = useInbox((s) => s.hasMore);
  const loadingMore = useInbox((s) => s.loadingMore);
  const load = useInbox((s) => s.load);
  const loadMore = useInbox((s) => s.loadMore);

  useEffect(() => {
    void load();
  }, [load]);

  if (phase === 'idle' || (phase === 'loading' && items.length === 0)) {
    return (
      <p role="status" className="inline-flex items-center gap-2 text-md text-muted">
        <Loader2 aria-hidden strokeWidth={1.5} className="size-icon motion-safe:animate-spin" />
        Carregando notificações…
      </p>
    );
  }
  if (phase === 'indisponivel') {
    return (
      <EmptyState
        icon={Bell}
        title="Ainda não disponível"
        description="As notificações ainda não estão disponíveis. O resto do Daily funciona normalmente."
      />
    );
  }
  if (phase === 'erro') {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="Não foi possível carregar"
        description={friendlyError(error)}
      >
        <Button variant="secondary" onClick={() => void load()}>
          Tentar de novo
        </Button>
      </EmptyState>
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState
        icon={Bell}
        title="Nenhuma notificação"
        description="Pedidos de amizade e convites para eventos aparecem aqui."
      />
    );
  }

  const now = appNow();
  return (
    <div className="flex flex-col gap-6">
      {groupItems(items, now).map(({ group, items: groupItemsList }) => (
        <section key={group} aria-label={GROUP_TITLE[group]} className="flex flex-col gap-1">
          <h2 className="text-md font-semibold tracking-tight">{GROUP_TITLE[group]}</h2>
          <ul aria-label={`Notificações: ${GROUP_TITLE[group]}`} className="flex flex-col">
            {groupItemsList.map((item) => (
              <Row key={item.id} item={item} now={now} />
            ))}
          </ul>
        </section>
      ))}
      {hasMore && (
        <Button variant="secondary" disabled={loadingMore} onClick={() => void loadMore()}>
          {loadingMore ? 'Carregando…' : 'Carregar mais'}
        </Button>
      )}
    </div>
  );
}

/** Página `/notificacoes`: pedidos de amizade, convites e avisos, com ações em linha. */
export function NotificationsPage() {
  const gate = useFriendsGate();
  const unread = useInbox((s) => s.unread);
  const items = useInbox((s) => s.items);
  const markAllRead = useInbox((s) => s.markAllRead);
  const anyUnread = unread > 0 || items.some((i) => !i.read);
  return (
    <PageShell
      title="Notificações"
      actions={
        gate === 'ok' && anyUnread ? (
          <Button
            variant="secondary"
            className="phone:w-full"
            onClick={() => markAllRead().catch(failed)}
          >
            <CheckCheck aria-hidden strokeWidth={1.5} className="size-icon-sm" />
            Marcar todas como lidas
          </Button>
        ) : undefined
      }
    >
      {gate === 'offline' ? (
        <EmptyState
          icon={WifiOff}
          title="Sem conexão"
          description={`${OFFLINE_INBOX} O resto do Daily continua funcionando.`}
        />
      ) : (
        <FriendsGate>
          <div className="flex flex-col gap-6">
            <ChallengeInvites autoLoad />
            <InboxContent />
          </div>
        </FriendsGate>
      )}
    </PageShell>
  );
}
