import { useId, useState } from 'react';
import { CHALLENGE_LIMITS, challengeDraftSchema } from '@daily/shared';
import { Button } from '../../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { useChallenges } from '../../lib/challenges/challenges-store';
import { periodDays, periodError } from '../../lib/challenges/period';
import { shiftDay } from '../../lib/dates';
import { useToasts } from '../../lib/toast-store';
import { friendlyError } from '../friends/FriendsGate';
import { FriendPicker, PhotoField, useHabitOptions, usePhotoPicker } from './dialogs';

interface CreateChallengeDialogProps {
  today: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}

/** Formulário curto: nome, descrição, capa, hábito, período e amigos. */
export function CreateChallengeDialog({ today, onClose, onCreated }: CreateChallengeDialogProps) {
  const habits = useHabitOptions();
  const create = useChallenges((s) => s.create);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [habitId, setHabitId] = useState(habits[0]?.value ?? '');
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(shiftDay(today, 29));
  const [friends, setFriends] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const cover = usePhotoPicker();
  const descId = useId();

  const habit = habits.find((h) => h.value === habitId);
  const draft = {
    name,
    description,
    habitId,
    habitLabel: (habit?.label ?? '').slice(0, CHALLENGE_LIMITS.habitMax),
    start,
    end,
    friends,
  };
  const parsed = challengeDraftSchema.safeParse(draft);
  const periodProblem = start && end ? periodError(start, end, today) : 'Escolha o período.';
  const nameError = tried && name.trim() === '' ? 'Dê um nome ao desafio.' : undefined;
  const friendsError =
    tried && friends.length === 0
      ? 'Convide pelo menos 1 amigo (de 2 a 20 participantes).'
      : undefined;

  const submit = () => {
    setTried(true);
    if (!parsed.success || periodProblem) return;
    setBusy(true);
    setError(null);
    create(
      {
        name: parsed.data.name,
        description: parsed.data.description,
        habit: parsed.data.habitLabel,
        start,
        end,
        friends,
      },
      habitId,
      cover.blob,
    )
      .then((id) => {
        useToasts.getState().push({ message: 'Desafio criado e convites enviados' });
        onCreated(id);
        onClose();
      })
      .catch((e: unknown) => {
        setError(friendlyError(e));
        setBusy(false);
      });
  };

  return (
    <Modal
      title="Novo desafio"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={busy || cover.busy || habits.length === 0}>
            {busy ? 'Criando…' : 'Criar desafio'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <TextField
          label="Nome"
          value={name}
          maxLength={CHALLENGE_LIMITS.nameMax}
          onChange={(e) => setName(e.target.value)}
          error={nameError}
          data-autofocus
        />
        <div className="flex flex-col gap-1">
          <TextAreaField
            label="Descrição (opcional)"
            value={description}
            maxLength={CHALLENGE_LIMITS.descriptionMax}
            onChange={(e) => setDescription(e.target.value)}
            aria-describedby={descId}
          />
          <p id={descId} className="self-end text-sm text-muted">
            {description.trim().length}/{CHALLENGE_LIMITS.descriptionMax}
          </p>
        </div>
        <PhotoField label="Capa (opcional)" picker={cover} />
        {habits.length === 0 ? (
          <p className="text-md text-muted">Crie um hábito em Hábitos para criar um desafio.</p>
        ) : (
          <SelectField
            label="Hábito"
            options={habits}
            value={habitId}
            onChange={(e) => setHabitId(e.target.value)}
          />
        )}
        <div className="grid grid-cols-2 gap-3 phone:grid-cols-1">
          <TextField
            label="Início"
            type="date"
            value={start}
            min={today}
            onChange={(e) => setStart(e.target.value)}
          />
          <TextField
            label="Fim"
            type="date"
            value={end}
            min={start}
            onChange={(e) => setEnd(e.target.value)}
            error={tried && periodProblem ? periodProblem : undefined}
            hint={!periodProblem ? `${periodDays(start, end)} dias` : undefined}
          />
        </div>
        <FriendPicker selected={friends} onChange={setFriends} />
        {friendsError && (
          <p role="alert" className="text-md text-danger">
            {friendsError}
          </p>
        )}
        {error && (
          <p role="alert" className="text-md text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
