import { afterEach, describe, expect, it, vi } from 'vitest';
import { scheduleReveal, SKELETON_DELAY_MS } from './delay';

describe('atraso do skeleton', () => {
  afterEach(() => vi.useRealTimers());

  it('só aparece depois de ~150 ms de espera', () => {
    vi.useFakeTimers();
    const show = vi.fn();
    scheduleReveal(show);
    vi.advanceTimersByTime(SKELETON_DELAY_MS - 1);
    expect(show).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(show).toHaveBeenCalledOnce();
    expect(SKELETON_DELAY_MS).toBe(150);
  });

  it('carregamento rápido cancela: o skeleton nunca pisca', () => {
    vi.useFakeTimers();
    const show = vi.fn();
    const cancel = scheduleReveal(show);
    vi.advanceTimersByTime(100);
    cancel();
    vi.advanceTimersByTime(1000);
    expect(show).not.toHaveBeenCalled();
  });
});
