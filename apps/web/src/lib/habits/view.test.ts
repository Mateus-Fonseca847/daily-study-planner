import { describe, expect, it } from 'vitest';
import { MemoryStorage } from '../data/local-storage-repository';
import {
  DEFAULT_HABITS_VIEW,
  HABITS_VIEW_KEY,
  parseHabitsView,
  readHabitsView,
  saveHabitsView,
} from './view';

describe('preferência de visão de Hábitos', () => {
  it('padrão é o Painel; valor ausente ou inválido cai no padrão', () => {
    expect(DEFAULT_HABITS_VIEW).toBe('painel');
    for (const raw of [null, undefined, '', 'grade', 'LISTA', '{"view":"lista"}']) {
      expect(parseHabitsView(raw)).toBe('painel');
    }
    expect(parseHabitsView('lista')).toBe('lista');
  });

  it('salva por dispositivo numa chave própria, fora do snapshot', () => {
    const storage = new MemoryStorage();
    expect(readHabitsView(storage)).toBe('painel');
    saveHabitsView('lista', storage);
    expect(storage.getItem(HABITS_VIEW_KEY)).toBe('lista');
    expect(readHabitsView(storage)).toBe('lista');
    storage.setItem(HABITS_VIEW_KEY, 'quadro');
    expect(readHabitsView(storage)).toBe('painel');
    expect(HABITS_VIEW_KEY.startsWith('daily:v')).toBe(false);
  });
});
