import { describe, expect, it } from 'vitest';
import { emptyForm, validateForm } from './form';
import { formChanged, nextQuickIndex, quickColors, samplePreview, QUICK_COLORS } from './screen';

const TODAY = '2026-11-10';

describe('formChanged', () => {
  const base = { ...emptyForm(TODAY), name: 'Ler' };

  it('sem mudança = falso; mudar nome, cor ou ícone = verdadeiro', () => {
    expect(formChanged(base, { ...base })).toBe(false);
    expect(formChanged(base, { ...base, name: 'Ler 20 min' })).toBe(true);
    expect(formChanged(base, { ...base, color: 'azul' })).toBe(base.color !== 'azul');
    expect(formChanged(base, { ...base, icon: 'dumbbell' })).toBe(base.icon !== 'dumbbell');
  });

  it('dias da semana: a ordem não importa, o conteúdo sim', () => {
    const a = { ...base, repeatMode: 'dias' as const, days: [1, 3, 5] };
    expect(formChanged(a, { ...a, days: [5, 1, 3] })).toBe(false);
    expect(formChanged(a, { ...a, days: [1, 3] })).toBe(true);
  });

  it('voltar ao valor original deixa de contar como alteração', () => {
    const edited = { ...base, name: 'Outro' };
    expect(formChanged(base, { ...edited, name: 'Ler' })).toBe(false);
  });
});

describe('validação do nome (a tela usa validateForm)', () => {
  it('vazio e longo demais têm mensagem em pt-BR', () => {
    const errorsOf = (name: string) => {
      const r = validateForm({ ...emptyForm(TODAY), name });
      return r.ok ? {} : r.errors;
    };
    expect(errorsOf('   ').name).toBe('Informe o nome do hábito.');
    expect(errorsOf('x'.repeat(61)).name).toBe('Use no máximo 60 caracteres.');
    expect(errorsOf('x'.repeat(60)).name).toBeUndefined();
  });
});

describe('samplePreview', () => {
  it('determinístico, 7 linhas por semana, níveis de 0 a 4 e vários níveis', () => {
    const a = samplePreview(20);
    expect(a).toEqual(samplePreview(20));
    expect(a).toHaveLength(20);
    expect(a.every((w) => w.length === 7)).toBe(true);
    const levels = new Set(a.flat());
    expect([...levels].every((l) => l >= 0 && l <= 4)).toBe(true);
    expect(levels.size).toBeGreaterThanOrEqual(4);
    expect(samplePreview(0)).toEqual([]);
  });
});

describe('quickColors', () => {
  it('cor curta ou desconhecida: a fileira padrão', () => {
    expect(quickColors('verde')).toEqual([...QUICK_COLORS]);
    expect(quickColors('roxo-antigo')).toEqual([...QUICK_COLORS]);
  });

  it('cor da paleta fora da fileira entra no lugar da última', () => {
    const row = quickColors('ciano');
    expect(row).toHaveLength(QUICK_COLORS.length);
    expect(row.at(-1)).toBe('ciano');
  });
});

describe('nextQuickIndex', () => {
  it('setas com volta, Home e End', () => {
    expect(nextQuickIndex(0, 'ArrowRight', 6)).toBe(1);
    expect(nextQuickIndex(5, 'ArrowRight', 6)).toBe(0);
    expect(nextQuickIndex(0, 'ArrowLeft', 6)).toBe(5);
    expect(nextQuickIndex(3, 'Home', 6)).toBe(0);
    expect(nextQuickIndex(3, 'End', 6)).toBe(5);
    expect(nextQuickIndex(3, 'a', 6)).toBeNull();
  });
});
