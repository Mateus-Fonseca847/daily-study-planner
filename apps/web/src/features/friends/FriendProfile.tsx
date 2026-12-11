import { useState } from 'react';
import { CalendarPlus, MoreHorizontal } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Button } from '../../components/ui/Button';
import { Menu, type MenuItem } from '../../components/ui/Menu';
import { Modal } from '../../components/ui/Modal';
import type { Friend } from '../../lib/social/friends-repository';
import { InviteDialog } from '../notifications/InviteDialog';
import { SocialAvatar } from '../social/SocialAvatar';

interface FriendProfileProps {
  friend: Friend;
  avatarUrl: string | null;
  /** Menu “…” (Desfazer amizade, Bloquear, Denunciar), o mesmo das listas. */
  menu: readonly MenuItem[];
  onClose: () => void;
}

/** “Amigos desde novembro de 2026” (a data vem do servidor; inválida → nada). */
export function friendsSinceText(since: string): string | null {
  const date = parseISO(since);
  if (Number.isNaN(date.getTime())) return null;
  return `Amigos desde ${format(date, "MMMM 'de' yyyy", { locale: ptBR })}`;
}

/**
 * Perfil enxuto de um amigo: foto, nome, @, “amigos desde” e a ação principal, convidar para um
 * evento. Painel à direita no desktop; tela cheia (sheet) no celular, como todo Modal.
 */
export function FriendProfile({ friend, avatarUrl, menu, onClose }: FriendProfileProps) {
  const [inviting, setInviting] = useState(false);
  const handle = `@${friend.username}`;
  const since = friendsSinceText(friend.since);

  if (inviting) {
    return <InviteDialog to={friend} onClose={() => setInviting(false)} />;
  }

  return (
    <Modal
      title={`Perfil de ${handle}`}
      variant="side"
      onClose={onClose}
      headerActions={
        <Menu
          label={`Mais ações para ${handle}`}
          align="end"
          items={menu.map((item) => ({
            ...item,
            onSelect: () => {
              onClose();
              item.onSelect();
            },
          }))}
          trigger={(props) => (
            <Button variant="icon" size="xs" aria-label={`Mais ações para ${handle}`} {...props}>
              <MoreHorizontal aria-hidden strokeWidth={1.5} className="size-icon" />
            </Button>
          )}
        />
      }
    >
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <SocialAvatar url={avatarUrl} name={friend.displayName || friend.username} size="lg" />
        <div className="flex flex-col gap-1">
          <p className="text-xl font-semibold text-fg">{friend.displayName || handle}</p>
          <p className="text-md text-muted">{handle}</p>
          {since && <p className="text-sm text-soft">{since}</p>}
        </div>
        <Button className="mt-2" onClick={() => setInviting(true)}>
          <CalendarPlus aria-hidden strokeWidth={1.5} className="size-icon" />
          Convidar para evento
        </Button>
      </div>
    </Modal>
  );
}
