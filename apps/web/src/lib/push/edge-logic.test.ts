import { describe, expect, it, vi } from 'vitest';
import {
  authorized,
  BACKOFF_MS,
  buildPayload,
  classify,
  deliver,
  deliverAll,
  MAX_RETRIES,
  parseDue,
  safeEqual,
  sendOptions,
  type Device,
  type DueReminder,
  type PushSender,
  type SendResult,
} from '../../../../../supabase/functions/send-due-reminders/logic';
import { parsePushPayload } from './payload';

const device = (id: string): Device => ({
  id,
  endpoint: `https://push.example/${id}`,
  p256dh: 'p',
  auth: 'a',
});

const reminder = (patch: Partial<DueReminder> = {}): DueReminder => ({
  usuario: 'u1',
  id: 'tarefa:e1@2026-12-07:15',
  tipo: 'tarefa',
  titulo: null,
  detalhe: 'Começa às 14:00',
  url: '/calendario?visao=dia&data=2026-12-07',
  dispositivos: [device('d1')],
  ...patch,
});

/** Envio simulado: responde, em ordem, os status de cada dispositivo. */
function fakeSender(script: Record<string, SendResult[]>): PushSender & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async send(d) {
      calls.push(d.id);
      const queue = script[d.id] ?? [];
      return queue.shift() ?? { status: 201 };
    },
  };
}

const noSleep = vi.fn(async () => undefined);

describe('carga e opções', () => {
  it('sem título liberado, diz só o tipo; o service worker aceita a carga', () => {
    const payload = buildPayload(reminder());
    expect(payload).toEqual({
      v: 1,
      titulo: 'Lembrete de tarefa',
      corpo: 'Começa às 14:00',
      tag: 'tarefa:e1@2026-12-07:15',
      url: '/calendario?visao=dia&data=2026-12-07',
    });
    expect(parsePushPayload(JSON.parse(JSON.stringify(payload)))).not.toBeNull();
  });

  it('mostra o título quando a pessoa permite', () => {
    expect(buildPayload(reminder({ titulo: 'Lista 3' })).titulo).toBe('Lista 3');
    expect(buildPayload(reminder({ tipo: 'habito', titulo: '  ' })).titulo).toBe(
      'Lembrete de hábito',
    );
  });

  it('TTL de 15 min; tarefa urgente, hábito normal, teste curto', () => {
    expect(sendOptions('tarefa')).toEqual({ ttl: 900, urgency: 'high' });
    expect(sendOptions('habito')).toEqual({ ttl: 900, urgency: 'normal' });
    expect(sendOptions('teste')).toEqual({ ttl: 300, urgency: 'high' });
  });
});

describe('classify', () => {
  it.each([
    [201, 'entregue'],
    [404, 'expirado'],
    [410, 'expirado'],
    [429, 'tentar_de_novo'],
    [503, 'tentar_de_novo'],
    [400, 'falhou'],
    [413, 'falhou'],
  ] as const)('%i → %s', (status, outcome) => {
    expect(classify({ status })).toBe(outcome);
  });
  it('falha de rede tenta de novo', () => {
    expect(classify({ status: null, error: 'x' })).toBe('tentar_de_novo');
  });
});

describe('deliver (novas tentativas com recuo)', () => {
  it('tenta de novo até 3 vezes, com recuo crescente', async () => {
    const sleep = vi.fn((ms: number) => Promise.resolve(void ms));
    const sender = fakeSender({
      d1: [{ status: 503 }, { status: null, error: 'x' }, { status: 429 }],
    });
    expect(await deliver(sender, device('d1'), '{}', sendOptions('tarefa'), sleep)).toBe(
      'entregue',
    );
    expect(sender.calls).toHaveLength(4);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([...BACKOFF_MS]);
  });

  it('desiste depois de 1 + 3 tentativas', async () => {
    const sender = fakeSender({ d1: Array.from({ length: 10 }, () => ({ status: 500 })) });
    expect(await deliver(sender, device('d1'), '{}', sendOptions('tarefa'), noSleep)).toBe(
      'falhou',
    );
    expect(sender.calls).toHaveLength(1 + MAX_RETRIES);
  });

  it('404/410 e 4xx não repetem; exceção do envio conta como rede', async () => {
    const sender = fakeSender({ d1: [{ status: 410 }], d2: [{ status: 400 }] });
    expect(await deliver(sender, device('d1'), '{}', sendOptions('tarefa'), noSleep)).toBe(
      'expirado',
    );
    expect(await deliver(sender, device('d2'), '{}', sendOptions('tarefa'), noSleep)).toBe(
      'falhou',
    );
    expect(sender.calls).toEqual(['d1', 'd2']);
    const throwing: PushSender = {
      send: vi.fn().mockRejectedValueOnce(new Error('dns')).mockResolvedValue({ status: 201 }),
    };
    expect(await deliver(throwing, device('d3'), '{}', sendOptions('habito'), noSleep)).toBe(
      'entregue',
    );
  });
});

describe('deliverAll', () => {
  it('falha só quando nenhum dispositivo recebeu; expirados são apagados', async () => {
    const sender = fakeSender({ d1: [{ status: 410 }], d3: [{ status: 400 }] });
    const report = await deliverAll(
      [
        reminder({ id: 'tarefa:a@2026-12-07:0', dispositivos: [device('d1'), device('d2')] }),
        reminder({ id: 'tarefa:b@2026-12-07:0', usuario: 'u2', dispositivos: [device('d3')] }),
      ],
      sender,
      noSleep,
    );
    expect(report).toEqual({
      entregues: ['d2'],
      expirados: ['d1'],
      falhas: [{ usuario: 'u2', id: 'tarefa:b@2026-12-07:0' }],
    });
  });
});

describe('autenticação do cron', () => {
  const secret = 's'.repeat(40);
  it('aceita só o segredo exato', () => {
    expect(authorized(secret, secret)).toBe(true);
    expect(authorized(`${secret}x`, secret)).toBe(false);
    expect(authorized('s'.repeat(39) + 't', secret)).toBe(false);
    expect(authorized(null, secret)).toBe(false);
  });
  it('segredo ausente ou curto no ambiente recusa tudo', () => {
    expect(authorized('', undefined)).toBe(false);
    expect(authorized('curto', 'curto')).toBe(false);
  });
  it('safeEqual compara bytes', () => {
    expect(safeEqual('ação', 'ação')).toBe(true);
    expect(safeEqual('ação', 'acao')).toBe(false);
  });
});

describe('parseDue', () => {
  it('descarta itens e dispositivos malformados', () => {
    const ok = reminder();
    expect(
      parseDue([
        ok,
        { ...ok, tipo: 'spam' },
        { ...ok, id: '' },
        { ...ok, dispositivos: [{ id: 'd9' }, device('d2')] },
        null,
      ]),
    ).toEqual([ok, { ...ok, dispositivos: [device('d2')] }]);
    expect(parseDue({})).toEqual([]);
  });
});
