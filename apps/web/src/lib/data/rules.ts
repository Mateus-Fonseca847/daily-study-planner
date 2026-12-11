import type { DataSnapshot, StudyEvent } from '@daily/shared';
import type { Draft } from './repository';

/**
 * O que fazer com as provas e tarefas de uma matéria excluída: tirá-las da matéria (padrão seguro)
 * ou excluí-las também (séries inteiras, com as exceções).
 */
export type SubjectDeletion = { kind: 'unlink-events' } | { kind: 'delete-events' };

export const eventsOfSubject = (
  snapshot: { events: readonly StudyEvent[] },
  subjectId: string,
): StudyEvent[] => snapshot.events.filter((event) => event.subjectId === subjectId);

/** Quantas provas e quantas tarefas (Tarefa e Especial; uma série conta 1) a matéria tem. */
export function subjectLinks(
  snapshot: { events: readonly StudyEvent[] },
  subjectId: string,
): { exams: number; tasks: number; total: number } {
  const owned = eventsOfSubject(snapshot, subjectId);
  const exams = owned.filter((e) => e.type === 'prova').length;
  return { exams, tasks: owned.length - exams, total: owned.length };
}

/** Remove eventos. Sessões de foco que apontavam para eles perdem o vínculo. */
export function removeEvents(snapshot: DataSnapshot, ids: ReadonlySet<string>): DataSnapshot {
  const drop = (id: string | null): string | null => (id !== null && ids.has(id) ? null : id);
  return {
    ...snapshot,
    events: snapshot.events.filter((event) => !ids.has(event.id)),
    exceptions: snapshot.exceptions.filter((ex) => !ids.has(ex.eventId)),
    focusSessions: snapshot.focusSessions.map((s) => ({ ...s, examId: drop(s.examId) })),
  };
}

/**
 * Exclui a matéria **de vez**. Sem provas e tarefas ligadas, direto; com elas, `resolution` é
 * obrigatória: desvinculá-las (ficam, sem matéria) ou excluí-las também (séries inteiras, com as
 * exceções). Sessões de foco ligadas à matéria perdem o vínculo; as ligadas a uma prova apagada,
 * também. Medalhas nunca são tocadas.
 */
export function applySubjectDeletion(
  snapshot: DataSnapshot,
  subjectId: string,
  resolution?: SubjectDeletion,
): DataSnapshot {
  const owned = eventsOfSubject(snapshot, subjectId);
  const unlinked: DataSnapshot = {
    ...snapshot,
    subjects: snapshot.subjects.filter((s) => s.id !== subjectId),
    focusSessions: snapshot.focusSessions.map((s) =>
      s.subjectId === subjectId ? { ...s, subjectId: null } : s,
    ),
  };
  if (owned.length === 0) return unlinked;
  if (!resolution) {
    throw new Error(
      'A matéria tem provas ou tarefas: escolha mantê-las sem matéria ou excluí-las.',
    );
  }
  if (resolution.kind === 'delete-events') {
    return removeEvents(unlinked, new Set(owned.map((e) => e.id)));
  }
  return {
    ...unlinked,
    events: unlinked.events.map((event) =>
      event.subjectId === subjectId ? { ...event, subjectId: null } : event,
    ),
  };
}

/** Cópia do evento: título “(cópia)”, pendente, subtarefas novas e desmarcadas. */
export function duplicateEventDraft(
  event: StudyEvent,
  newId: () => string,
  createdAt: string,
): Draft<StudyEvent> {
  // A cópia é um evento comum: a marca de evento em conjunto é de um convite só (v8).
  const { id: _id, compartilhado: _shared, ...rest } = event;
  void _id;
  void _shared;
  return {
    ...rest,
    title: `${event.title} (cópia)`,
    status: 'pendente',
    subtasks: event.subtasks.map((c) => ({ ...c, id: newId(), done: false })),
    createdAt,
  };
}
