import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bell, BellOff, Send, Trash2 } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Checkbox } from '../../components/ui/Checkbox';
import { TextField } from '../../components/ui/Field';
import { useAuth } from '../../lib/auth/auth-store';
import { InboxPrefsSection } from '../notifications/InboxPrefsSection';
import { usePush } from '../../lib/push/push-store';
import type { NotificationPrefs } from '../../lib/push/api';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Aviso de quando não dá para ativar (sem login, sem suporte, iPhone fora do app…). */
function blockedMessage(status: string, availability: string, permission: string): string | null {
  if (status === 'disabled' || availability === 'indisponivel') {
    return 'As notificações ainda não estão disponíveis. O resto do Daily funciona normalmente.';
  }
  if (status !== 'signed-in') return 'Entre com sua conta Google para receber notificações.';
  if (availability === 'ios-instalar') {
    return 'No iPhone e no iPad, as notificações só funcionam no app instalado: no Safari, toque em Compartilhar → “Adicionar à Tela de Início” e abra o Daily por lá.';
  }
  if (availability === 'sem-suporte') return 'Este navegador não recebe notificações.';
  if (permission === 'denied') {
    return 'As notificações estão bloqueadas neste navegador. Libere nas configurações do site (ícone ao lado do endereço) e volte aqui.';
  }
  return null;
}

/** Preferências → Notificações: ativar neste aparelho, dispositivos e o que lembrar. */
export function NotificationsSection() {
  const status = useAuth((s) => s.status);
  const push = usePush();
  const [params] = useSearchParams();
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (status === 'loading') return;
    void usePush.getState().load();
  }, [status]);

  useEffect(() => {
    if (params.get('secao') === 'notificacoes') ref.current?.scrollIntoView({ block: 'start' });
  }, [params]);

  if (status === 'loading') return null;

  const blocked = push.enabled ? null : blockedMessage(status, push.availability, push.permission);
  const save = (patch: Partial<NotificationPrefs>) => void push.savePrefs(patch);
  const saveTime = (key: 'quietStart' | 'quietEnd' | 'allDayTime', value: string) => {
    if (value === '' && key !== 'allDayTime') save({ [key]: null });
    else if (TIME_RE.test(value)) save({ [key]: value });
  };
  const quietOn = push.prefs.quietStart !== null && push.prefs.quietEnd !== null;

  return (
    <section
      ref={ref}
      id="notificacoes"
      aria-labelledby="notifications-title"
      className="flex flex-col gap-4 rounded-xl border-hair p-6 phone:p-4"
    >
      <h2 id="notifications-title" className="text-lg font-semibold tracking-tight">
        Notificações
      </h2>
      <p className="text-md text-muted">
        Lembretes de tarefas e hábitos chegam mesmo com o Daily fechado, neste dispositivo. Por
        padrão a notificação não mostra o título, só o tipo e a hora.
      </p>

      {blocked ? (
        <p className="text-md text-soft" data-testid="push-blocked">
          {blocked}
        </p>
      ) : push.enabled ? (
        <div className="flex flex-wrap items-center gap-2 stack-on-phone">
          <p className="text-md" data-testid="push-status">
            Ativadas neste dispositivo.
          </p>
          <Button variant="secondary" disabled={push.busy} onClick={() => void push.disable()}>
            <BellOff aria-hidden strokeWidth={1.5} className="size-icon" />
            Desativar neste dispositivo
          </Button>
        </div>
      ) : (
        <div>
          <Button disabled={push.busy} onClick={() => void push.enable()}>
            <Bell aria-hidden strokeWidth={1.5} className="size-icon" />
            Ativar neste dispositivo
          </Button>
        </div>
      )}

      {push.error && (
        <p role="alert" className="text-md text-danger">
          {push.error}
        </p>
      )}
      {push.notice && (
        <p role="status" className="text-md text-soft">
          {push.notice}
        </p>
      )}

      {push.enabled && (
        <>
          <div className="flex flex-col gap-2">
            <h3 className="text-md font-semibold">Dispositivos</h3>
            {push.loading && push.devices.length === 0 ? (
              <p className="text-md text-muted">Carregando…</p>
            ) : (
              <ul className="flex flex-col gap-2" aria-label="Dispositivos ativados">
                {push.devices.map((device) => (
                  <li
                    key={device.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border-hair px-3 py-2"
                  >
                    <span className="text-md">
                      {device.label}
                      {device.id === push.deviceId && (
                        <span className="text-muted"> · este dispositivo</span>
                      )}
                    </span>
                    <span className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        disabled={push.busy}
                        onClick={() => void push.sendTest(device.id)}
                      >
                        <Send aria-hidden strokeWidth={1.5} className="size-icon" />
                        Enviar notificação de teste
                      </Button>
                      <Button
                        variant="outline"
                        disabled={push.busy}
                        aria-label={`Remover ${device.label}`}
                        onClick={() => void push.removeDevice(device.id)}
                      >
                        <Trash2 aria-hidden strokeWidth={1.5} className="size-icon" />
                        Remover
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-md font-semibold">O que lembrar</h3>
            <Checkbox
              plain
              label="Lembretes de tarefas e compromissos"
              checked={push.prefs.tasks}
              disabled={push.busy}
              onChange={(e) => save({ tasks: e.target.checked })}
            />
            <Checkbox
              plain
              label="Lembretes de hábitos"
              checked={push.prefs.habits}
              disabled={push.busy}
              onChange={(e) => save({ habits: e.target.checked })}
            />
            <Checkbox
              plain
              label="Mostrar o título na notificação"
              checked={push.prefs.showTitle}
              disabled={push.busy}
              onChange={(e) => save({ showTitle: e.target.checked })}
            />
            <Checkbox
              plain
              label="Horário de silêncio"
              checked={quietOn}
              disabled={push.busy}
              onChange={(e) =>
                save(
                  e.target.checked
                    ? { quietStart: '22:00', quietEnd: '07:00' }
                    : { quietStart: null, quietEnd: null },
                )
              }
            />
            <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
              {quietOn && (
                <>
                  <TextField
                    label="Silêncio começa"
                    type="time"
                    defaultValue={push.prefs.quietStart ?? ''}
                    key={`qs-${push.prefs.quietStart}`}
                    onBlur={(e) => saveTime('quietStart', e.target.value)}
                  />
                  <TextField
                    label="Silêncio termina"
                    type="time"
                    defaultValue={push.prefs.quietEnd ?? ''}
                    key={`qe-${push.prefs.quietEnd}`}
                    onBlur={(e) => saveTime('quietEnd', e.target.value)}
                  />
                </>
              )}
              <TextField
                label="Hora dos compromissos de dia inteiro"
                type="time"
                defaultValue={push.prefs.allDayTime}
                key={`ad-${push.prefs.allDayTime}`}
                onBlur={(e) => saveTime('allDayTime', e.target.value)}
              />
            </div>
            <p className="text-sm text-muted">
              No silêncio, o lembrete espera e chega quando o horário termina.
            </p>
          </div>
        </>
      )}
      <InboxPrefsSection />
    </section>
  );
}
