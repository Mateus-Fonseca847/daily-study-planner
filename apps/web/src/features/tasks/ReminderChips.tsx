import { Link } from 'react-router-dom';
import { EVENT_REMINDER_MAX, type EventReminder } from '@daily/shared';
import { reminderLabel, reminderOptions, toggleReminder } from '../../lib/reminders/options';

interface ReminderChipsProps {
  value: readonly EventReminder[];
  allDay: boolean;
  onChange: (next: EventReminder[]) => void;
}

const CHIP =
  'h-field rounded-full border-hair border-line-strong px-3 text-sm text-soft hover:bg-hover disabled:opacity-50 aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-accent-fg coarse:min-h-touch';

/** Lembretes do compromisso: até 3 opções (valem para todas as ocorrências da série). */
export function ReminderChips({ value, allDay, onChange }: ReminderChipsProps) {
  const options = reminderOptions(allDay);
  const extra = value.filter((r) => !options.some((o) => o.beforeMin === r.beforeMin));
  const full = value.length >= EVENT_REMINDER_MAX;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex flex-wrap gap-1" role="group" aria-label="Lembretes">
        {[...options, ...extra.map((r) => ({ beforeMin: r.beforeMin, label: '' }))].map((o) => {
          const on = value.some((r) => r.beforeMin === o.beforeMin);
          return (
            <button
              key={o.beforeMin}
              type="button"
              aria-pressed={on}
              disabled={!on && full}
              className={CHIP}
              onClick={() => onChange(toggleReminder(value, o.beforeMin))}
            >
              {o.label || reminderLabel(o.beforeMin, allDay)}
            </button>
          );
        })}
      </div>
      <p className="text-sm text-muted">
        {value.length > 0 ? (
          <>
            Chega nos dispositivos ativados em{' '}
            <Link to="/preferencias?secao=notificacoes" className="underline">
              Notificações
            </Link>
            .
          </>
        ) : (
          `Até ${EVENT_REMINDER_MAX} lembretes.`
        )}
      </p>
    </div>
  );
}
