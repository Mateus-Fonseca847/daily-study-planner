import { useEffect, useState } from 'react';
import { Checkbox } from '../../components/ui/Checkbox';
import { useAuth } from '../../lib/auth/auth-store';
import { inboxActive, useInbox } from '../../lib/notifications/inbox-store';
import { useSocial } from '../../lib/social/social-store';
import { friendlyError } from '../friends/FriendsGate';

/**
 * Preferências → Notificações → “Amigos e convites”: o que entra na caixa de Notificações. Só
 * aparece com o perfil social ativo (sem ele, nenhuma requisição social é feita). Um convite
 * recebido sempre aparece: o interruptor de convites controla o aviso “@fulano aceitou”.
 */
export function InboxPrefsSection() {
  const status = useAuth((s) => s.status);
  const cached = useSocial((s) => s.cached);
  const prefs = useInbox((s) => s.prefs);
  const [error, setError] = useState<string | null>(null);
  const active = status === 'signed-in' && cached !== null && !cached.disabled && inboxActive();

  useEffect(() => {
    if (!active) return;
    useInbox
      .getState()
      .loadPrefs()
      .catch((e: unknown) => setError(friendlyError(e)));
  }, [active]);

  if (!active) return null;

  const save = (patch: { friendships?: boolean; invites?: boolean }) => {
    setError(null);
    useInbox
      .getState()
      .savePrefs(patch)
      .catch((e: unknown) => setError(friendlyError(e)));
  };

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-md font-semibold">Amigos e convites</h3>
      <p className="text-sm text-muted">O que aparece na página Notificações.</p>
      {prefs ? (
        <>
          <Checkbox
            plain
            role="switch"
            label="Pedidos e amizades aceitas"
            checked={prefs.friendships}
            onChange={(e) => save({ friendships: e.target.checked })}
          />
          <Checkbox
            plain
            role="switch"
            label="Convites aceitos por amigos"
            checked={prefs.invites}
            onChange={(e) => save({ invites: e.target.checked })}
          />
        </>
      ) : (
        !error && <p className="text-md text-muted">Carregando…</p>
      )}
      {error && (
        <p role="alert" className="text-md text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
