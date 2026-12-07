import { useId, useMemo, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { moveEventWithUndo } from '../../lib/data/actions';
import { useData } from '../../lib/data/app-store';
import { findView } from '../../lib/recurrence/expand';
import { formatPreviewDate } from '../../lib/recurrence/presets';
import { requestMove, useMoveRequest } from '../../lib/tasks/move-store';
import { ScopeDialog } from './ScopeDialog';

const INPUT =
  'h-field min-w-0 rounded-md bg-hover px-2 text-base text-fg aria-invalid:outline-1 aria-invalid:outline-danger';

/** “Mover para…”: a alternativa ao arrastar, com data e hora (teclado e leitor de tela). */
function MoveToDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const formId = useId();
  const dateId = useId();
  const timeId = useId();
  const events = useData((s) => s.events);
  const exceptions = useData((s) => s.exceptions);
  const event = useMemo(() => findView(events, exceptions, id), [events, exceptions, id]);
  const [date, setDate] = useState(event?.start.slice(0, 10) ?? '');
  const [time, setTime] = useState(event?.start.slice(11, 16) ?? '');
  const [error, setError] = useState<string | null>(null);
  if (!event) return null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
      setError('Informe a data e a hora.');
      return;
    }
    const [h = 0, m = 0] = time.split(':').map(Number);
    onClose();
    requestMove(id, { date, minutes: h * 60 + m });
  };

  return (
    <Modal
      title={`Mover “${event.title}” para…`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form={formId}>
            Mover
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="flex flex-wrap gap-3 pb-2">
        <label htmlFor={dateId} className="flex flex-col gap-1 text-base text-soft">
          Data
          <input
            id={dateId}
            type="date"
            data-autofocus
            value={date}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setDate(e.target.value)}
            className={INPUT}
          />
        </label>
        <label htmlFor={timeId} className="flex flex-col gap-1 text-base text-soft">
          Hora
          <input
            id={timeId}
            type="time"
            value={time}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setTime(e.target.value)}
            className={INPUT}
          />
        </label>
        {error && (
          <p role="alert" className="w-full text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

/**
 * Diálogos de mover, abertos de qualquer lugar (arrastar no calendário, menu do painel, Tarefas):
 * “Mover para…” e o escopo numa ocorrência de série.
 */
export function MoveHost() {
  const pending = useMoveRequest((s) => s.pending);
  const set = useMoveRequest((s) => s.set);
  const close = () => set(null);
  if (!pending) return null;
  if (pending.kind === 'escolher') return <MoveToDialog id={pending.id} onClose={close} />;
  const date = pending.id.slice(pending.id.lastIndexOf('@') + 1);
  return (
    <ScopeDialog
      mode="mover"
      when={formatPreviewDate(date, date)}
      onConfirm={(scope) => {
        close();
        moveEventWithUndo(pending.id, scope, pending.range);
      }}
      onClose={close}
    />
  );
}
