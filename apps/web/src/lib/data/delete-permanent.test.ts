import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataSnapshotSchema, type DataSnapshot } from '@daily/shared';
import { buildFacts } from '../achievements/facts';
import { evaluate } from '../achievements/evaluate';
import { expandEvents } from '../recurrence/expand';
import { fakeCloud, last, settle, setup } from '../sync/test-helpers';
import { applySubjectDeletion, removeEvents, subjectLinks } from './rules';
import { exam, makeSnapshot, subject, task } from './test-utils';

const medal = { id: 'preparado', level: 1, levels: ['2026-11-01T12:00:00'], featured: true };

/** Matéria com uma prova, uma tarefa avulsa e uma série (com exceção); outra matéria intacta. */
const base = (): DataSnapshot =>
  dataSnapshotSchema.parse(
    makeSnapshot({
      subjects: [subject('mat'), subject('fis')],
      events: [
        exam('p1', 'mat'),
        task('t1', { subjectId: 'mat' }),
        task('serie', {
          subjectId: 'mat',
          start: '2026-11-11T19:00:00',
          end: '2026-11-11T20:00:00',
          recurrence: { freq: 'semanal', interval: 1, weekdays: [3], end: { kind: 'nunca' } },
        }),
        task('t2', { subjectId: 'fis' }),
      ],
      exceptions: [
        {
          id: 'serie@2026-11-18',
          eventId: 'serie',
          originalDate: '2026-11-18',
          kind: 'alterada',
          status: 'concluido',
        },
      ],
      focusSessions: [
        {
          id: 'f1',
          startedAt: '2026-11-05T10:00:00',
          plannedSec: 1500,
          actualSec: 1500,
          status: 'concluida',
          subjectId: 'mat',
          examId: 'p1',
          origin: 'cronometro',
          note: '',
        },
      ],
      achievements: [medal],
    }),
  );

describe('contagem do diálogo da matéria', () => {
  it('provas e tarefas ligadas (uma série conta uma)', () => {
    expect(subjectLinks(base(), 'mat')).toEqual({ exams: 1, tasks: 2, total: 3 });
    expect(subjectLinks(base(), 'fis')).toEqual({ exams: 0, tasks: 1, total: 1 });
    expect(subjectLinks(base(), 'nenhuma')).toEqual({ exams: 0, tasks: 0, total: 0 });
  });
});

describe('excluir matéria permanentemente', () => {
  it('sem itens ligados: some direto, sem pedir escolha', () => {
    const empty = makeSnapshot({ subjects: [subject('vazia')] });
    expect(applySubjectDeletion(empty, 'vazia').subjects).toEqual([]);
  });

  it('com itens ligados, sem escolha: recusa (o diálogo sempre pergunta)', () => {
    expect(() => applySubjectDeletion(base(), 'mat')).toThrow(/escolha/);
  });

  it('“excluir também”: apaga a prova, a tarefa e a série inteira com as exceções', () => {
    const out = dataSnapshotSchema.parse(
      applySubjectDeletion(base(), 'mat', { kind: 'delete-events' }),
    );
    expect(out.subjects.map((s) => s.id)).toEqual(['fis']);
    expect(out.events.map((e) => e.id)).toEqual(['t2']);
    expect(out.exceptions).toEqual([]);
    expect(
      expandEvents(out.events, out.exceptions, { from: '2026-11-01', to: '2026-12-31' }),
    ).toHaveLength(1);
    // A sessão de foco fica, sem os vínculos apagados.
    expect(out.focusSessions[0]).toMatchObject({ subjectId: null, examId: null });
  });

  it('“manter”: nada some além da matéria; a série segue com as exceções', () => {
    const out = dataSnapshotSchema.parse(
      applySubjectDeletion(base(), 'mat', { kind: 'unlink-events' }),
    );
    expect(out.events).toHaveLength(4);
    expect(out.events.filter((e) => e.subjectId === 'mat')).toEqual([]);
    expect(out.exceptions).toHaveLength(1);
    expect(out.focusSessions[0]).toMatchObject({ subjectId: null, examId: 'p1' });
  });

  it.each(['unlink-events', 'delete-events'] as const)(
    'medalhas conquistadas ficam e o progresso continua calculável (%s)',
    (kind) => {
      const out = applySubjectDeletion(base(), 'mat', { kind });
      expect(out.achievements).toEqual([medal]);
      const facts = buildFacts({ ...out, seededAt: '2026-11-01T00:00:00' }, '2026-11-20T10:00:00');
      // Avaliar de novo nunca rebaixa nem remove o que já foi conquistado.
      const changes = evaluate(facts, out.achievements, { retroactive: false });
      expect(changes.find((a) => a.id === medal.id)).toBeUndefined();
    },
  );
});

describe('excluir prova permanentemente', () => {
  it('apaga a prova e os conteúdos; sessões perdem o vínculo; medalhas ficam', () => {
    const out = dataSnapshotSchema.parse(removeEvents(base(), new Set(['p1'])));
    expect(out.events.some((e) => e.id === 'p1')).toBe(false);
    expect(out.focusSessions[0]?.examId).toBeNull();
    expect(out.achievements).toEqual([medal]);
  });
});

describe('a exclusão não volta de outro aparelho', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it('o aparelho A exclui e envia; o B, sem edição própria, baixa a versão sem a matéria', async () => {
    const cloud = fakeCloud({ data: base() });
    // A e B começam sincronizados com a nuvem.
    const a = setup(cloud, base());
    await a.engine.start();
    await settle();
    const b = setup(cloud, base(), null);
    await b.engine.start();
    await settle();

    a.edit(applySubjectDeletion(a.snap, 'mat', { kind: 'delete-events' }));
    await vi.advanceTimersByTimeAsync(200);
    await settle();
    expect((cloud.row!.data as DataSnapshot).subjects.map((s) => s.id)).toEqual(['fis']);

    // B abre de novo (ou volta a ficar visível) e sincroniza: baixa, não reenvia o antigo.
    await b.engine.start();
    await settle();
    expect(last(b.status)).toBe('synced');
    expect(b.snap.subjects.map((s) => s.id)).toEqual(['fis']);
    expect(b.snap.events.map((e) => e.id)).toEqual(['t2']);
    expect((cloud.row!.data as DataSnapshot).events.map((e) => e.id)).toEqual(['t2']);
  });
});
