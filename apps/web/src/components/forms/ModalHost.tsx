import { useUi } from '../../lib/ui-store';
import { HabitInsightsScreen } from '../../features/habits/insights/HabitInsightsScreen';
import { HabitScreen } from '../../features/habits/screen/HabitScreen';
import { FocusLogModal } from '../../features/focus/FocusLogModal';
import { TaskPanel } from '../../features/tasks/TaskPanel';
import { SubjectDeleteModal, SubjectFormModal } from './SubjectModals';

/** Renderiza o modal ativo (formulários abrem de qualquer lugar via `useUi`). */
export function ModalHost() {
  const modal = useUi((s) => s.modal);
  const close = useUi((s) => s.close);
  if (!modal) return null;
  switch (modal.kind) {
    case 'event':
      return (
        <TaskPanel
          eventId={modal.eventId}
          type={modal.type}
          date={modal.date}
          time={modal.time}
          onClose={close}
        />
      );
    case 'subject':
      return <SubjectFormModal subject={modal.subject} onClose={close} />;
    case 'habit':
      return (
        <HabitScreen
          key={modal.habit?.id ?? 'novo'}
          habit={modal.habit}
          origin={modal.origin}
          onClose={close}
        />
      );
    case 'habit-insights':
      return (
        <HabitInsightsScreen
          key={modal.habitId}
          habitId={modal.habitId}
          origin={modal.origin}
          onClose={close}
        />
      );
    case 'subject-delete':
      return <SubjectDeleteModal subject={modal.subject} onClose={close} />;
    case 'focus-log':
      return <FocusLogModal onClose={close} />;
  }
}
