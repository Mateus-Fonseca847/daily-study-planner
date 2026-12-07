import type { EventType } from '@daily/shared';

/** O que some ao excluir: a prova e os conteúdos dela, ou a tarefa e as subtarefas. */
export function deleteSummary(event: { type: EventType; subtasks: readonly unknown[] }): string {
  const n = event.subtasks.length;
  if (event.type === 'prova') {
    return n === 0
      ? 'A prova será apagada do calendário, das listas e das estatísticas.'
      : `A prova e ${n === 1 ? 'o seu conteúdo' : `os seus ${n} conteúdos`} serão apagados do calendário, das listas e das estatísticas.`;
  }
  const what = event.type === 'especial' ? 'O compromisso' : 'A tarefa';
  return n === 0
    ? `${what} some do calendário e das listas.`
    : `${what} e ${n === 1 ? 'a subtarefa' : `as ${n} subtarefas`} somem do calendário e das listas.`;
}
