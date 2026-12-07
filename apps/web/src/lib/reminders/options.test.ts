import { describe, expect, it } from 'vitest';
import { reminderLabel, reminderOptions, toggleReminder } from './options';

describe('opções de lembrete', () => {
  it('com hora em minutos; dia inteiro em dias', () => {
    expect(reminderOptions(false)[0]).toEqual({ beforeMin: 0, label: 'Na hora' });
    expect(reminderOptions(true).map((o) => o.beforeMin)).toEqual([0, 1440, 2880, 10080]);
  });

  it('liga em ordem, desliga e para em 3', () => {
    let r = toggleReminder([], 60);
    r = toggleReminder(r, 0);
    expect(r).toEqual([{ beforeMin: 0 }, { beforeMin: 60 }]);
    r = toggleReminder(r, 10);
    expect(toggleReminder(r, 30)).toEqual(r);
    expect(toggleReminder(r, 0)).toEqual([{ beforeMin: 10 }, { beforeMin: 60 }]);
  });

  it('rótulo de valores fora das opções', () => {
    expect(reminderLabel(30, false)).toBe('30 min antes');
    expect(reminderLabel(4320, false)).toBe('3 dias antes');
    expect(reminderLabel(120, false)).toBe('2 h antes');
    expect(reminderLabel(45, true)).toBe('45 min antes');
  });
});
