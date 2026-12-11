import { useEffect, useId, useMemo, useState } from 'react';
import { CalendarPlus, Info } from 'lucide-react';
import {
  INVITE_LIMITS,
  inviteSnapshotSchema,
  type InviteEventType,
  type InviteSnapshot,
  type StudyEvent,
} from '@daily/shared';
import { Button } from '../../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useData } from '../../lib/data/app-store';
import { dayKey } from '../../lib/dates';
import { appNow } from '../../lib/fixture';
import { useInbox, type InviteSource } from '../../lib/notifications/inbox-store';
import {
  firstFutureOccurrence,
  SNAPSHOT_PROBLEM_TEXT,
  snapshotFromEvent,
} from '../../lib/notifications/invites';
import { durationText, snapshotWhen } from '../../lib/notifications/present';
import type { Person } from '../../lib/social/friends-repository';
import { useFriends } from '../../lib/social/friends-store';
import { useToasts } from '../../lib/toast-store';
import { friendlyError } from '../friends/FriendsGate';

type Origin = 'novo' | 'tarefa';

const TYPE_OPTIONS: { value: InviteEventType; label: string }[] = [
  { value: 'tarefa', label: 'Tarefa' },
  { value: 'especial', label: 'Especial' },
];
const DURATIONS = [0, 30, 60, 90, 120, 180, 240];

/** Limites em linguagem simples (os mesmos do servidor). */
export const INVITE_LIMITS_TEXT = `Até ${INVITE_LIMITS.sendsPerDay} convites por dia e ${INVITE_LIMITS.pendingSent} aguardando resposta. O convite vale até o início do evento (no máximo ${INVITE_LIMITS.validDays} dias).`;

interface InviteDialogProps {
  /** Amigo já escolhido (perfil do amigo). Sem ele, o diálogo pede para escolher. */
  to?: Person;
  /** Evento já escolhido (painel de tarefa; numa série, a série). Sem ele: formulário curto ou uma tarefa. */
  event?: StudyEvent;
  onClose: () => void;
}

interface Prepared {
  snapshot: InviteSnapshot;
  source: InviteSource;
}

/** Instantâneo e origem de um evento existente (numa série, a 1ª ocorrência futura). */
function prepareFromEvent(
  event: StudyEvent,
  series: StudyEvent | undefined,
  exceptions: Parameters<typeof firstFutureOccurrence>[1],
  today: string,
): Prepared | string {
  const base = series ?? event;
  if (base.recurrence) {
    const occurrence = firstFutureOccurrence(base, exceptions, today);
    if (!occurrence) return SNAPSHOT_PROBLEM_TEXT.sem_futuro;
    const result = snapshotFromEvent(occurrence, true);
    return result.ok
      ? { snapshot: result.snapshot, source: { kind: 'ocorrencia', occurrenceId: occurrence.id } }
      : SNAPSHOT_PROBLEM_TEXT[result.problem];
  }
  if (base.start.slice(0, 10) < today) return SNAPSHOT_PROBLEM_TEXT.sem_futuro;
  const result = snapshotFromEvent(base);
  return result.ok
    ? { snapshot: result.snapshot, source: { kind: 'evento', eventId: base.id } }
    : SNAPSHOT_PROBLEM_TEXT[result.problem];
}

/**
 * Convidar um amigo para um evento em conjunto: escolher o amigo e o evento (formulário curto ou
 * uma tarefa não recorrente), ver o resumo com os limites e enviar. Quem convida já fica com o
 * evento na agenda, marcado “Aguardando @amigo”.
 */
export function InviteDialog({ to, event, onClose }: InviteDialogProps) {
  const ids = { form: useId() };
  const friends = useFriends((s) => s.lists.friends);
  const friendsPhase = useFriends((s) => s.phase);
  const loadFriends = useFriends((s) => s.load);
  const events = useData((s) => s.events);
  const exceptions = useData((s) => s.exceptions);
  const sendInvite = useInbox((s) => s.sendInvite);
  const today = dayKey(appNow());

  const [friendId, setFriendId] = useState(to?.id ?? '');
  const [origin, setOrigin] = useState<Origin>('novo');
  const [pickedId, setPickedId] = useState('');
  const [form, setForm] = useState({
    titulo: '',
    data: today,
    hora: '',
    duracao: 60,
    tipo: 'tarefa' as InviteEventType,
    descricao: '',
  });
  const [summary, setSummary] = useState<Prepared | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!to && friendsPhase === 'idle') void loadFriends();
  }, [to, friendsPhase, loadFriends]);

  const person: Person | undefined = to ?? friends.find((f) => f.id === friendId);

  /** Tarefas e especiais que podem virar convite: avulsos, futuros, pendentes e sem convite. */
  const pickable = useMemo(
    () =>
      events
        .filter(
          (e) =>
            e.type !== 'prova' &&
            !e.recurrence &&
            !e.compartilhado &&
            e.status === 'pendente' &&
            e.start.slice(0, 10) >= today,
        )
        .sort((a, b) => a.start.localeCompare(b.start)),
    [events, today],
  );

  const prepare = (): Prepared | string => {
    if (!person) return 'Escolha um amigo.';
    if (event) return prepareFromEvent(event, undefined, exceptions, today);
    if (origin === 'tarefa') {
      const picked = pickable.find((e) => e.id === pickedId);
      return picked
        ? prepareFromEvent(picked, undefined, exceptions, today)
        : 'Escolha uma tarefa.';
    }
    const candidate = {
      titulo: form.titulo.trim(),
      data: form.data,
      hora: form.hora || null,
      duracao_min: form.hora && form.duracao > 0 ? form.duracao : null,
      tipo: form.tipo,
      descricao: form.descricao.trim() || null,
    };
    const parsed = inviteSnapshotSchema.safeParse(candidate);
    if (!parsed.success) return parsed.error.issues[0]?.message ?? 'Confira os dados do evento.';
    if (parsed.data.data < today) return 'Escolha uma data a partir de hoje.';
    return { snapshot: parsed.data, source: { kind: 'novo' } };
  };

  const review = () => {
    const result = prepare();
    if (typeof result === 'string') {
      setProblem(result);
      return;
    }
    setProblem(null);
    setSummary(result);
  };

  const send = async () => {
    if (!summary || !person) return;
    setBusy(true);
    setProblem(null);
    try {
      await sendInvite(person, summary.snapshot, summary.source);
      useToasts.getState().push({ message: `Convite enviado para @${person.username}` });
      onClose();
    } catch (error) {
      setProblem(friendlyError(error));
      setBusy(false);
    }
  };

  const footer = summary ? (
    <>
      <Button variant="secondary" disabled={busy} onClick={() => setSummary(null)}>
        Voltar
      </Button>
      <Button disabled={busy} onClick={() => void send()}>
        {busy ? 'Enviando…' : 'Enviar convite'}
      </Button>
    </>
  ) : (
    <>
      <Button variant="secondary" onClick={onClose}>
        Cancelar
      </Button>
      <Button type="submit" form={ids.form}>
        Revisar convite
      </Button>
    </>
  );

  return (
    <Modal title="Convidar para evento" onClose={onClose} footer={footer}>
      {summary && person ? (
        <div className="flex flex-col gap-4">
          <section
            aria-label="Resumo do convite"
            className="flex flex-col gap-1 rounded-md bg-surface p-inset"
          >
            <p className="text-sm text-muted">Para @{person.username}</p>
            <p className="text-lg font-semibold text-fg">{summary.snapshot.titulo}</p>
            <p className="text-md text-fg">
              {snapshotWhen(summary.snapshot)} ·{' '}
              {summary.snapshot.tipo === 'especial' ? 'Especial' : 'Tarefa'}
            </p>
            {summary.snapshot.descricao && (
              <p className="text-md whitespace-pre-line text-soft">{summary.snapshot.descricao}</p>
            )}
          </section>
          {summary.snapshot.de_serie && (
            <p className="flex items-start gap-2 text-sm text-soft">
              <Info aria-hidden strokeWidth={1.5} className="mt-0.5 size-icon-sm shrink-0" />
              Este evento se repete: só a próxima ocorrência vai no convite. Ela sai da série e vira
              um evento em conjunto na sua agenda.
            </p>
          )}
          <p className="text-sm text-muted">
            O evento entra na sua agenda agora, marcado “Aguardando @{person.username}”. Se @
            {person.username} aceitar, ele entra também na agenda dele; depois disso, cada um cuida
            da sua cópia.
          </p>
          <p className="text-sm text-muted">{INVITE_LIMITS_TEXT}</p>
          {problem && (
            <p role="alert" className="text-sm text-danger">
              {problem}
            </p>
          )}
        </div>
      ) : (
        <form
          id={ids.form}
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            review();
          }}
        >
          {!to && (
            <SelectField
              label="Amigo"
              value={friendId}
              onChange={(e) => setFriendId(e.target.value)}
              options={[
                { value: '', label: friends.length ? 'Escolha um amigo' : 'Nenhum amigo ainda' },
                ...friends.map((f) => ({
                  value: f.id,
                  label: `${f.displayName} (@${f.username})`,
                })),
              ]}
            />
          )}
          {event ? (
            <p className="flex items-center gap-2 text-md text-fg">
              <CalendarPlus
                aria-hidden
                strokeWidth={1.5}
                className="size-icon shrink-0 text-soft"
              />
              {event.title}
            </p>
          ) : (
            <>
              <SegmentedControl
                aria-label="Evento do convite"
                block
                options={[
                  { value: 'novo', label: 'Novo evento' },
                  { value: 'tarefa', label: 'Uma tarefa' },
                ]}
                value={origin}
                onChange={setOrigin}
              />
              {origin === 'tarefa' ? (
                <SelectField
                  label="Tarefa"
                  value={pickedId}
                  onChange={(e) => setPickedId(e.target.value)}
                  options={[
                    {
                      value: '',
                      label: pickable.length
                        ? 'Escolha uma tarefa'
                        : 'Nenhuma tarefa futura sem repetição',
                    },
                    ...pickable.map((e) => ({
                      value: e.id,
                      label: `${e.title} — ${e.start.slice(8, 10)}/${e.start.slice(5, 7)}`,
                    })),
                  ]}
                />
              ) : (
                <>
                  <TextField
                    label="Título"
                    value={form.titulo}
                    maxLength={INVITE_LIMITS.titleMax}
                    onChange={(e) => setForm({ ...form, titulo: e.target.value })}
                  />
                  <div className="grid grid-cols-2 gap-3 phone:grid-cols-1">
                    <TextField
                      label="Data"
                      type="date"
                      min={today}
                      value={form.data}
                      onChange={(e) => setForm({ ...form, data: e.target.value })}
                    />
                    <TextField
                      label="Hora (opcional)"
                      type="time"
                      value={form.hora}
                      onChange={(e) => setForm({ ...form, hora: e.target.value })}
                    />
                  </div>
                  <SelectField
                    label="Duração (opcional)"
                    disabled={!form.hora}
                    value={form.duracao}
                    onChange={(e) => setForm({ ...form, duracao: Number(e.target.value) })}
                    options={DURATIONS.map((m) => ({
                      value: m,
                      label: m === 0 ? 'Sem duração' : durationText(m),
                    }))}
                  />
                  <SegmentedControl
                    aria-label="Tipo"
                    options={TYPE_OPTIONS}
                    value={form.tipo}
                    onChange={(tipo) => setForm({ ...form, tipo })}
                  />
                  <TextAreaField
                    label="Descrição (opcional)"
                    value={form.descricao}
                    maxLength={INVITE_LIMITS.descriptionMax}
                    onChange={(e) => setForm({ ...form, descricao: e.target.value })}
                  />
                </>
              )}
            </>
          )}
          {problem && (
            <p role="alert" className="text-sm text-danger">
              {problem}
            </p>
          )}
        </form>
      )}
    </Modal>
  );
}
