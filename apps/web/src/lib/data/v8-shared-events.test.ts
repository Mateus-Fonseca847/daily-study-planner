import { describe, expect, it } from 'vitest';
import { dataSnapshotSchema, studyEventSchema } from '@daily/shared';
import { readBackupFile } from './backup';
import { DATA_VERSION, parseEnvelope, serializeEnvelope } from './envelope';
import {
  LEGACY_V7_KEY,
  LocalStorageRepository,
  MemoryStorage,
  PRE_MIGRATION_KEYS,
  PRE_V8_KEY,
  STORAGE_KEY,
} from './local-storage-repository';
import { FIXED_NOW, makeSnapshot, task } from './test-utils';

const CONVITE = '0b9a1f3e-7c55-4c2e-9d41-2a7f3b8c6d10';
const shared = {
  conviteId: CONVITE,
  comUsuario: 'bia',
  papel: 'convidante',
  estado: 'aguardando',
} as const;
const v7Data = () =>
  dataSnapshotSchema.parse(
    makeSnapshot({ events: [{ ...task('a'), reminders: [{ beforeMin: 5 }] }] }),
  );
const v7Raw = () => JSON.stringify({ app: 'daily', version: 7, data: v7Data() });

describe('migração v7 → v8 (eventos em conjunto)', () => {
  it('só sobe a versão: nenhum dado muda (idempotente)', () => {
    const result = parseEnvelope(v7Raw(), FIXED_NOW);
    if (!result.ok) throw new Error(result.error);
    expect(DATA_VERSION).toBe(8);
    expect(result.migratedFrom).toBe(7);
    expect(result.snapshot).toEqual(v7Data());
    expect(result.snapshot.events[0]).not.toHaveProperty('compartilhado');
    const again = parseEnvelope(serializeEnvelope(result.snapshot, FIXED_NOW), FIXED_NOW);
    expect(again.ok && again.snapshot).toEqual(result.snapshot);
  });

  it('repositório: lê daily:v7, guarda daily:v7:pre-v8 e nunca reescreve daily:v7', () => {
    const storage = new MemoryStorage();
    storage.setItem(LEGACY_V7_KEY, v7Raw());
    const repo = new LocalStorageRepository(storage, { now: () => FIXED_NOW });
    expect(repo.issue).toBeNull();
    expect(STORAGE_KEY).toBe('daily:v8');
    expect(PRE_V8_KEY).toBe('daily:v7:pre-v8');
    expect(PRE_MIGRATION_KEYS[7]).toBe(PRE_V8_KEY);
    expect(storage.getItem(PRE_V8_KEY)).toBe(v7Raw());
    expect(storage.getItem(LEGACY_V7_KEY)).toBe(v7Raw());
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).version).toBe(8);
    expect(repo.snapshot().events[0]?.reminders).toEqual([{ beforeMin: 5 }]);
  });

  it('um app v7 em cache grava só em daily:v7: o dado v8 mais novo nunca é sobrescrito', () => {
    const storage = new MemoryStorage();
    const v8 = dataSnapshotSchema.parse(
      makeSnapshot({ events: [{ ...task('novo'), compartilhado: shared }] }),
    );
    storage.setItem(STORAGE_KEY, serializeEnvelope(v8, FIXED_NOW));
    storage.setItem(LEGACY_V7_KEY, v7Raw()); // a aba antiga continua gravando no formato dela
    const repo = new LocalStorageRepository(storage, { now: () => FIXED_NOW });
    expect(repo.snapshot().events.map((e) => [e.id, e.compartilhado?.conviteId])).toEqual([
      ['novo', CONVITE],
    ]);
  });

  it('importa v1 a v8, exporta v8 e recusa v9', () => {
    for (const version of [1, 2, 3, 4, 5, 6, 7]) {
      const data =
        version === 1
          ? { subjects: [], events: [] }
          : version <= 2
            ? {
                subjects: [],
                events: [],
                preferences: {
                  name: '',
                  waterGoalMl: 2000,
                  cupMl: 250,
                  focusDurationSec: 1500,
                  lockByDefault: false,
                },
                goals: [],
                goalLogs: [],
                waterLogs: [],
                focusSessions: [],
              }
            : v7Data();
      if (version >= 3 && version <= 6) continue; // cobertos pelos testes de cada versão
      expect(
        readBackupFile(JSON.stringify({ app: 'daily', version, data })).ok,
        `v${version}`,
      ).toBe(true);
    }
    const v8 = dataSnapshotSchema.parse(
      makeSnapshot({ events: [{ ...task('a'), compartilhado: shared }] }),
    );
    const file = serializeEnvelope(v8, FIXED_NOW);
    expect(JSON.parse(file).version).toBe(8);
    const back = readBackupFile(file);
    expect(back.ok && back.snapshot.events[0]?.compartilhado).toEqual(shared);
    expect(readBackupFile(JSON.stringify({ app: 'daily', version: 9, data: v8 })).ok).toBe(false);
  });
});

describe('schema do evento compartilhado', () => {
  const event = (compartilhado: unknown) =>
    studyEventSchema.safeParse({ ...task('a'), compartilhado }).success;

  it('aceita a marca completa e o estado padrão “aceito”', () => {
    expect(event(undefined)).toBe(true);
    expect(event(shared)).toBe(true);
    const parsed = studyEventSchema.parse({
      ...task('a'),
      compartilhado: { conviteId: CONVITE, comUsuario: 'ana', papel: 'convidado' },
    });
    expect(parsed.compartilhado?.estado).toBe('aceito');
  });

  it('recusa id que não é uuid, papel desconhecido e @ vazio', () => {
    expect(event({ ...shared, conviteId: 'x' })).toBe(false);
    expect(event({ ...shared, papel: 'dono' })).toBe(false);
    expect(event({ ...shared, comUsuario: '' })).toBe(false);
  });
});
