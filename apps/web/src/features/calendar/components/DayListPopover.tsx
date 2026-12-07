import type { StudyEvent } from '@daily/shared';
import { Popover } from '../../../components/ui/Popover';
import { CalendarChip } from './CalendarChip';

interface DayListPopoverProps {
  anchor: HTMLElement;
  label: string;
  events: readonly StudyEvent[];
  selectedId: string | null;
  onClose: () => void;
  onSelect: (event: StudyEvent) => void;
}

/** Lista completa de eventos do dia (aberta pelo link “+N mais”). */
export function DayListPopover({
  anchor,
  label,
  events,
  selectedId,
  onClose,
  onSelect,
}: DayListPopoverProps) {
  return (
    <Popover anchor={anchor} onClose={onClose} aria-label={label}>
      <h2 className="mb-3 text-md font-semibold">{label}</h2>
      <ul className="flex flex-col gap-1">
        {events.map((event) => (
          <li key={event.id}>
            <CalendarChip
              event={event}
              size="list"
              selected={selectedId === event.id}
              onSelect={() => onSelect(event)}
            />
          </li>
        ))}
      </ul>
    </Popover>
  );
}
