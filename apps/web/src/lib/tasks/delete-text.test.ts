import { describe, expect, it } from 'vitest';
import { deleteSummary } from './delete-text';

describe('deleteSummary', () => {
  it('prova diz que os conteúdos vão junto', () => {
    expect(deleteSummary({ type: 'prova', subtasks: [1, 2, 3] })).toBe(
      'A prova e os seus 3 conteúdos serão apagados do calendário, das listas e das estatísticas.',
    );
    expect(deleteSummary({ type: 'prova', subtasks: [1] })).toContain('o seu conteúdo');
    expect(deleteSummary({ type: 'prova', subtasks: [] })).toBe(
      'A prova será apagada do calendário, das listas e das estatísticas.',
    );
  });

  it('tarefa e especial', () => {
    expect(deleteSummary({ type: 'tarefa', subtasks: [] })).toBe(
      'A tarefa some do calendário e das listas.',
    );
    expect(deleteSummary({ type: 'especial', subtasks: [1, 2] })).toBe(
      'O compromisso e as 2 subtarefas somem do calendário e das listas.',
    );
  });
});
