import { describe, expect, it } from 'vitest';
import { dataSnapshotSchema } from '@daily/shared';
import { applySubjectDeletion, duplicateEventDraft, removeEvents } from './rules';
import { timedTask, exam, makeSnapshot, snapshot, subject, task } from './test-utils';

describe('applySubjectDeletion', () => {
  it('exclui direto uma matéria sem eventos, sem exigir resolução', () => {
    const base = makeSnapshot({ subjects: [subject('a'), subject('b')] });
    expect(applySubjectDeletion(base, 'a').subjects.map((s) => s.id)).toEqual(['b']);
  });

  it('exige uma escolha quando há eventos associados', () => {
    expect(() => applySubjectDeletion(snapshot(), 'mat')).toThrow(/escolha/);
  });

  it('“apagar eventos” remove só os eventos da matéria', () => {
    const base = makeSnapshot({
      subjects: [subject('mat'), subject('fis')],
      events: [exam('e1', 'mat'), timedTask('b1', 'fis'), task('t1', { subjectId: 'mat' })],
    });
    const result = applySubjectDeletion(base, 'mat', { kind: 'delete-events' });
    expect(result.subjects.map((s) => s.id)).toEqual(['fis']);
    expect(result.events.map((e) => e.id)).toEqual(['b1']);
    expect(dataSnapshotSchema.safeParse(result).success).toBe(true);
  });

  it('“manter” tira a matéria das provas e tarefas, que continuam existindo', () => {
    const base = makeSnapshot({
      subjects: [subject('mat'), subject('fis')],
      events: [
        exam('e1', 'mat'),
        task('t1', { subjectId: 'mat' }),
        task('t2', { subjectId: 'fis' }),
      ],
    });
    const result = applySubjectDeletion(base, 'mat', { kind: 'unlink-events' });
    expect(result.subjects.map((s) => s.id)).toEqual(['fis']);
    expect(result.events.map((e) => [e.id, e.subjectId])).toEqual([
      ['e1', null],
      ['t1', null],
      ['t2', 'fis'],
    ]);
    expect(dataSnapshotSchema.safeParse(result).success).toBe(true);
  });
});

describe('removeEvents', () => {
  it('remove só os eventos pedidos', () => {
    const result = removeEvents(snapshot(), new Set(['e1']));
    expect(result.events.map((e) => e.id)).toEqual(['t1']);
  });
});

describe('duplicateEventDraft', () => {
  it('copia com novas subtarefas desmarcadas, pendente e com nova data de criação', () => {
    let n = 0;
    const draft = duplicateEventDraft(
      exam('e1', 'mat', { status: 'concluido' }),
      () => `n-${++n}`,
      '2026-11-20T10:00:00',
    );
    expect(draft).toMatchObject({
      title: 'Prova e1 (cópia)',
      status: 'pendente',
      type: 'prova',
      createdAt: '2026-11-20T10:00:00',
    });
    expect(draft.subtasks.map((c) => [c.id, c.done])).toEqual([
      ['n-1', false],
      ['n-2', false],
    ]);
    expect('id' in draft).toBe(false);
  });
});

describe('sessões de foco vinculadas', () => {
  const session = (patch: object) => ({
    id: 's1',
    startedAt: '2026-11-09T14:00:00',
    plannedSec: 1500,
    actualSec: 1500,
    status: 'concluida' as const,
    subjectId: null,
    examId: null,
    origin: 'cronometro' as const,
    note: '',
    ...patch,
  });

  it('excluir uma prova desfaz o vínculo da sessão (nada fica pendurado)', () => {
    const base = makeSnapshot({
      ...snapshot(),
      focusSessions: [session({ examId: 'e1', subjectId: 'mat' })],
    });
    const result = removeEvents(base, new Set(['e1']));
    expect(result.focusSessions[0]).toMatchObject({
      examId: null,
      subjectId: 'mat',
    });
    expect(dataSnapshotSchema.safeParse(result).success).toBe(true);
  });

  it('manter ou apagar os eventos: a sessão sempre perde o vínculo com a matéria', () => {
    const base = makeSnapshot({
      ...snapshot(),
      focusSessions: [session({ subjectId: 'mat' })],
    });
    const kept = applySubjectDeletion(base, 'mat', { kind: 'unlink-events' });
    expect(kept.focusSessions[0]?.subjectId).toBeNull();
    const deleted = applySubjectDeletion(base, 'mat', { kind: 'delete-events' });
    expect(deleted.focusSessions[0]?.subjectId).toBeNull();
    expect(dataSnapshotSchema.safeParse(deleted).success).toBe(true);
  });

  it('excluir matéria sem eventos também desfaz o vínculo da sessão', () => {
    const base = makeSnapshot({
      subjects: [subject('a')],
      focusSessions: [session({ subjectId: 'a' })],
    });
    expect(applySubjectDeletion(base, 'a').focusSessions[0]?.subjectId).toBeNull();
  });
});
