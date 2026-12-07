import { createPortal } from 'react-dom';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { cn } from '../../../lib/cn';
import { parseDayKey } from '../../../lib/dates';
import { chipStyle, EVENT_TYPE_META } from '../../../lib/event-meta';
import { formatHm, minuteOfDay } from '../../../lib/tasks/move';
import { useCalendarDrag } from '../lib/drag-store';

/**
 * “Fantasma” do chip arrastado: segue o ponteiro (sem receber eventos) e diz onde ele cai
 * (“qui., 12 · 14:15”) ou que soltar ali cancela. Sem animação (respeita `prefers-reduced-motion`).
 */
export function DragGhost() {
  const source = useCalendarDrag((s) => s.source);
  const target = useCalendarDrag((s) => s.target);
  const edge = useCalendarDrag((s) => s.edge);
  const x = useCalendarDrag((s) => s.x);
  const y = useCalendarDrag((s) => s.y);
  if (!source) return null;
  const meta = EVENT_TYPE_META[source.type];
  const Icon = meta.icon;
  const style = chipStyle(source);
  const where = target
    ? `${format(parseDayKey(target.date), 'EEE, d MMM', { locale: ptBR })} · ${formatHm(
        target.minutes ?? minuteOfDay(source.start),
      )}`
    : edge === -1
      ? 'Período anterior…'
      : edge === 1
        ? 'Próximo período…'
        : 'Solte no calendário (Esc cancela)';
  return createPortal(
    <div
      aria-hidden
      className="pointer-events-none fixed top-0 left-0 z-50 w-max max-w-drag-ghost rounded-sm bg-raised shadow-popover"
      style={{ transform: `translate(${x + 12}px, ${y + 12}px)` }}
    >
      <div className={cn('flex flex-col rounded-sm border-l-stripe px-2 py-chip-y', style.chip)}>
        <span className={cn('flex items-center gap-1 text-2xs font-medium lowercase', style.text)}>
          <Icon strokeWidth={1.5} className="size-icon-sm shrink-0" />
          {meta.label}
        </span>
        <span className="truncate text-sm font-semibold text-fg">{source.title}</span>
        <span className="truncate text-2xs text-soft">{where}</span>
      </div>
    </div>,
    document.body,
  );
}
