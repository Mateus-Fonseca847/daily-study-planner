import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Habit } from '@daily/shared';
import { Button } from '../../../components/ui/Button';
import { Checkbox } from '../../../components/ui/Checkbox';
import { TextField } from '../../../components/ui/Field';
import { Modal } from '../../../components/ui/Modal';
import { useData } from '../../../lib/data/app-store';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

interface ReminderDialogProps {
  habit: Habit;
  now: Date;
  onClose: () => void;
}

/** “Lembrete…” do menu do cartão: liga, desliga e muda o horário (não cria regra nova). */
export function ReminderDialog({ habit, now, onClose }: ReminderDialogProps) {
  const [on, setOn] = useState(habit.reminder?.enabled ?? true);
  const [time, setTime] = useState(habit.reminder?.time ?? '08:00');
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    if (on && !TIME_RE.test(time)) {
      setError('Informe o horário do lembrete.');
      return;
    }
    useData.getState().updateHabit(
      habit.id,
      // Desligar guarda o horário (para religar depois); sem horário válido, nenhum lembrete.
      { reminder: TIME_RE.test(time) ? { time, enabled: on } : null },
      now,
    );
    onClose();
  };

  return (
    <Modal
      title={`Lembrete de ${habit.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save}>Salvar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        <Checkbox
          plain
          label="Lembrar todo dia agendado"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
        />
        <TextField
          label="Horário"
          type="time"
          value={time}
          disabled={!on}
          error={error ?? undefined}
          onChange={(e) => setTime(e.target.value)}
        />
        <p className="text-sm text-muted">
          Não lembra em dias de descanso nem quando o hábito já foi cumprido. Chega nos dispositivos
          ativados em{' '}
          <Link to="/preferencias?secao=notificacoes" className="underline" onClick={onClose}>
            Notificações
          </Link>
          .
        </p>
      </div>
    </Modal>
  );
}
