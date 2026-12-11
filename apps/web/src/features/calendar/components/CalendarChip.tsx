import type { StudyEvent } from '@daily/shared';
import { EventChip } from '../../../components/ui/EventChip';
import { sharedLabel } from '../../../lib/notifications/invites';
import { recurrenceText } from '../../../lib/recurrence/view';
import type { ChipSize } from '../../../lib/tasks/complete-control';
import { ChipComplete } from '../../tasks/ChipComplete';
import { eventTimeRange } from '../lib/format';
import { useChipDrag, useIsDragging } from '../lib/use-chip-drag';

interface CalendarChipProps {
  event: StudyEvent;
  selected: boolean;
  /** Tamanho do controle de concluir (regra em `lib/tasks/complete-control.ts`). */
  size: ChipSize;
  onSelect: (event: StudyEvent, anchor: HTMLElement) => void;
  dense?: boolean;
}

/** Chip de compromisso do calendário: abre o painel, conclui com um clique e arrasta para outro dia. */
export function CalendarChip({ event, selected, size, onSelect, dense }: CalendarChipProps) {
  const drag = useChipDrag(event);
  const dragging = useIsDragging(event.id);
  return (
    <EventChip
      eventType={event.type}
      title={event.title}
      time={eventTimeRange(event)}
      status={event.status}
      recurrence={recurrenceText(event)}
      shared={event.compartilhado ? sharedLabel(event.compartilhado) : null}
      selected={selected}
      dragging={dragging}
      {...(dense ? { 'data-touch': 'dense' } : {})}
      onClick={(e) => onSelect(event, e.currentTarget)}
      {...drag}
      trailing={<ChipComplete event={event} size={size} />}
    />
  );
}
