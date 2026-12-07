import { describe, expect, it } from 'vitest';
import { dataSnapshotSchema, EVERY_DAY, habitSchema, studyEventSchema } from '@daily/shared';
import { readBackupFile } from './backup';
import { DATA_VERSION, parseEnvelope, serializeEnvelope } from './envelope';
import {
  LEGACY_V6_KEY,
  LocalStorageRepository,
  MemoryStorage,
  PRE_V7_KEY,
  STORAGE_KEY,
} from './local-storage-repository';
import { FIXED_NOW, makeSnapshot, task } from './test-utils';

const v6Data = () => dataSnapshotSchema.parse(makeSnapshot({ events: [task('a')] }));
const v6Raw = () => JSON.stringify({ app: 'daily', version: 6, data: v6Data() });

describe('migração v6 → v7 (lembretes)', () => {
  it('só sobe a versão: nenhum dado muda (idempotente)', () => {
    const result = parseEnvelope(v6Raw(), FIXED_NOW);
    if (!result.ok) throw new Error(result.error);
    expect(DATA_VERSION).toBe(7);
    expect(result.migratedFrom).toBe(6);
    expect(result.snapshot).toEqual(v6Data());
    expect(result.snapshot.events[0]).not.toHaveProperty('reminders');
    const again = parseEnvelope(serializeEnvelope(result.snapshot, FIXED_NOW), FIXED_NOW);
    expect(again.ok && again.snapshot).toEqual(result.snapshot);
  });

  it('repositório: lê daily:v6, guarda daily:v6:pre-v7 e nunca reescreve daily:v6', () => {
    const storage = new MemoryStorage();
    storage.setItem(LEGACY_V6_KEY, v6Raw());
    const repo = new LocalStorageRepository(storage, { now: () => FIXED_NOW });
    expect(repo.issue).toBeNull();
    expect(STORAGE_KEY).toBe('daily:v7');
    expect(PRE_V7_KEY).toBe('daily:v6:pre-v7');
    expect(storage.getItem(PRE_V7_KEY)).toBe(v6Raw());
    expect(storage.getItem(LEGACY_V6_KEY)).toBe(v6Raw());
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).version).toBe(7);
  });

  it('um app v6 em cache grava só em daily:v6: o dado v7 mais novo nunca é sobrescrito', () => {
    const storage = new MemoryStorage();
    const v7 = dataSnapshotSchema.parse(
      makeSnapshot({ events: [{ ...task('novo'), reminders: [{ beforeMin: 15 }] }] }),
    );
    storage.setItem(STORAGE_KEY, serializeEnvelope(v7, FIXED_NOW));
    storage.setItem(LEGACY_V6_KEY, v6Raw()); // a aba antiga continua gravando no formato dela
    const repo = new LocalStorageRepository(storage, { now: () => FIXED_NOW });
    expect(repo.snapshot().events.map((e) => [e.id, e.reminders])).toEqual([
      ['novo', [{ beforeMin: 15 }]],
    ]);
  });

  it('importa v1 a v7, exporta v7 e recusa v8', () => {
    expect(readBackupFile(v6Raw()).ok).toBe(true);
    const v7 = dataSnapshotSchema.parse(makeSnapshot({ events: [task('a')] }));
    const file = serializeEnvelope(v7, FIXED_NOW);
    expect(JSON.parse(file).version).toBe(7);
    expect(readBackupFile(file).ok).toBe(true);
    expect(readBackupFile(JSON.stringify({ app: 'daily', version: 8, data: v7 })).ok).toBe(false);
    expect(
      readBackupFile(JSON.stringify({ version: 1, data: { subjects: [], events: [] } })).ok,
    ).toBe(true);
  });
});

describe('schemas dos lembretes', () => {
  const event = (reminders: unknown) =>
    studyEventSchema.safeParse({ ...task('a'), reminders }).success;

  it('compromisso: até 3, sem repetir, de 0 min a 30 dias antes', () => {
    expect(event(undefined)).toBe(true);
    expect(event([])).toBe(true);
    expect(event([{ beforeMin: 0 }, { beforeMin: 15 }, { beforeMin: 43_200 }])).toBe(true);
    expect(event([{ beforeMin: 0 }, { beforeMin: 5 }, { beforeMin: 10 }, { beforeMin: 15 }])).toBe(
      false,
    );
    expect(event([{ beforeMin: 15 }, { beforeMin: 15 }])).toBe(false);
    expect(event([{ beforeMin: 43_201 }])).toBe(false);
    expect(event([{ beforeMin: -1 }])).toBe(false);
    expect(event([{ beforeMin: 1.5 }])).toBe(false);
  });

  it('hábito: horário HH:mm e ligado/desligado', () => {
    const base = {
      id: 'h1',
      name: 'Ler',
      icon: 'dumbbell',
      color: 'ciano',
      type: 'check',
      unit: '',
      source: 'manual',
      rules: [{ since: '2026-11-01', repeat: EVERY_DAY, target: null, time: null }],
      createdAt: '2026-11-01T08:00:00',
      archivedAt: null,
      endsOn: null,
      order: 0,
    };
    const habit = (reminder: unknown) => habitSchema.safeParse({ ...base, reminder }).success;
    expect(habit(undefined)).toBe(true);
    expect(habit({ time: '07:30', enabled: true })).toBe(true);
    expect(habit({ time: '07:30', enabled: false })).toBe(true);
    expect(habit({ time: '24:00', enabled: true })).toBe(false);
    expect(habit({ time: '7:30', enabled: true })).toBe(false);
  });
});
