import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TARGET,
  parsePushPayload,
  PUSH_BODY_MAX,
  PUSH_ICON,
  safeTarget,
  toNotification,
} from './payload';

describe('safeTarget', () => {
  it.each([
    ['/habitos', '/habitos'],
    ['/tarefas', '/tarefas'],
    ['/calendario?visao=dia&data=2026-12-07', '/calendario?visao=dia&data=2026-12-07'],
    ['/preferencias?secao=notificacoes', '/preferencias?secao=notificacoes'],
  ])('aceita destino interno conhecido: %s', (input, expected) => {
    expect(safeTarget(input)).toBe(expected);
  });

  it.each([
    'https://evil.example/x',
    '//evil.example/x',
    'javascript:alert(1)',
    '/\\evil.example',
    '/amigos',
    '/calendario?visao=dia&next=https://x',
    '/calendario?data=amanhã',
    '/calendario?visao=dia&visao=mes',
    '/calendario#x',
    'habitos',
    '',
    42,
    null,
  ])('recusa %j → padrão', (input) => {
    expect(safeTarget(input)).toBe(DEFAULT_TARGET);
  });
});

describe('parsePushPayload', () => {
  const ok = {
    v: 1,
    titulo: 'Lembrete',
    corpo: 'Lista 3 em 15 min',
    tag: 'tarefa:a@2026-12-07:15',
    url: '/tarefas',
  };

  it('aceita a carga da Edge Function', () => {
    expect(parsePushPayload(ok)).toEqual({
      title: 'Lembrete',
      body: 'Lista 3 em 15 min',
      tag: 'tarefa:a@2026-12-07:15',
      url: '/tarefas',
    });
  });

  it('recusa versão, tipos e campos vazios', () => {
    expect(parsePushPayload({ ...ok, v: 2 })).toBeNull();
    expect(parsePushPayload({ ...ok, titulo: '  ' })).toBeNull();
    expect(parsePushPayload({ ...ok, corpo: 3 })).toBeNull();
    expect(parsePushPayload([ok])).toBeNull();
    expect(parsePushPayload('texto')).toBeNull();
  });

  it('corta textos longos, tira controles e troca destino externo pelo padrão', () => {
    const p = parsePushPayload({ ...ok, corpo: `a\u0007${'x'.repeat(500)}`, url: 'https://x.y' });
    expect(p?.body.length).toBe(PUSH_BODY_MAX);
    expect(p?.body.startsWith('a x')).toBe(true);
    expect(p?.url).toBe(DEFAULT_TARGET);
  });

  it('vira opções de notificação com tag, ícone e destino', () => {
    const { title, options } = toNotification(parsePushPayload(ok)!);
    expect(title).toBe('Lembrete');
    expect(options).toMatchObject({ tag: ok.tag, icon: PUSH_ICON, data: { url: '/tarefas' } });
  });
});
