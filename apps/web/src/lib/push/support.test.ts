import { describe, expect, it } from 'vitest';
import { PushError, toPushError } from './api';
import { deviceLabel, pushAvailability, vapidKeyBytes, type PushEnvironment } from './support';

const env = (patch: Partial<PushEnvironment> = {}): PushEnvironment => ({
  cloud: true,
  vapidKey: 'BAAA',
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotification: true,
  platform: 'desktop-chromium',
  standalone: false,
  ...patch,
});

describe('pushAvailability', () => {
  it('sem nuvem ou sem chave VAPID = ainda não disponível', () => {
    expect(pushAvailability(env({ cloud: false }))).toBe('indisponivel');
    expect(pushAvailability(env({ vapidKey: undefined }))).toBe('indisponivel');
  });

  it('iPhone/iPad só no app instalado', () => {
    expect(pushAvailability(env({ platform: 'ios' }))).toBe('ios-instalar');
    expect(pushAvailability(env({ platform: 'ios', standalone: true }))).toBe('ok');
  });

  it('sem PushManager = sem suporte', () => {
    expect(pushAvailability(env({ hasPushManager: false }))).toBe('sem-suporte');
    expect(pushAvailability(env())).toBe('ok');
  });
});

describe('vapidKeyBytes', () => {
  it('decodifica base64url sem preenchimento', () => {
    expect(Array.from(vapidKeyBytes('_-8'))).toEqual([0xff, 0xef]);
  });
});

describe('deviceLabel', () => {
  it('navegador e sistema, sem nada além do user agent', () => {
    expect(
      deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36 Edg/131.0'),
    ).toBe('Edge no Windows');
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36')).toBe(
      'Chrome no Android',
    );
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Safari/605.1', 5)).toBe(
      'Safari no iPad',
    );
    expect(deviceLabel('???')).toBe('Navegador');
  });
});

describe('toPushError', () => {
  it('tabela ou função ausente = indisponível', () => {
    expect(toPushError({ code: '42P01' }).kind).toBe('indisponivel');
    expect(toPushError({ code: 'PGRST202' }).kind).toBe('indisponivel');
  });

  it('rede e desconhecido, com mensagem em pt-BR', () => {
    expect(toPushError(new TypeError('Failed to fetch')).kind).toBe('rede');
    const other = toPushError({ message: 'boom' });
    expect(other.kind).toBe('desconhecido');
    expect(other.message).toMatch(/Algo deu errado/);
    expect(toPushError(new PushError('limite')).kind).toBe('limite');
  });
});
