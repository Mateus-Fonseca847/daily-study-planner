import { describe, expect, it } from 'vitest';
import { CREATABLE_TYPES, typeOptionsFor } from './type-options';

describe('tipos do painel', () => {
  it('Prova fica fora das opções de eventos novos', () => {
    expect(CREATABLE_TYPES).toEqual(['tarefa', 'especial']);
    expect(typeOptionsFor(undefined)).not.toContain('prova');
    expect(typeOptionsFor('tarefa')).not.toContain('prova');
  });

  it('uma Prova existente continua exibida com o seu tipo', () => {
    expect(typeOptionsFor('prova')).toContain('prova');
  });
});
