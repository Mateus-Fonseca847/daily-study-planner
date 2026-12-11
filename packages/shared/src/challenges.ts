import { z } from 'zod';

/**
 * Desafios em grupo (Prompt 22). As regras são iguais às do banco
 * (supabase/migrations/20261212000002_challenges_functions.sql): o banco é quem garante; aqui é
 * conveniência (validar antes de enviar e explicar os limites).
 */
export const CHALLENGE_LIMITS = {
  nameMax: 40,
  descriptionMax: 280,
  habitMax: 60,
  captionMax: 200,
  minDays: 7,
  maxDays: 90,
  /** O início pode ser marcado até 60 dias à frente. */
  startAheadMax: 60,
  /** Participantes, contando quem criou. */
  minMembers: 2,
  maxMembers: 20,
  /** Desafios ativos por pessoa. */
  activeMax: 5,
  /** Criados por semana (7 dias corridos). */
  createdPerWeek: 3,
  /** Registro de um dia passado: até 2 dias depois. */
  backfillDays: 2,
  /** Bytes da foto (WebP). */
  photoBytes: 409_600,
  /** Maior lado da foto. */
  photoSide: 1080,
} as const;

const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** O que o formulário “Novo desafio” envia (o servidor valida de novo). */
export const challengeDraftSchema = z
  .object({
    name: z.string().trim().min(1).max(CHALLENGE_LIMITS.nameMax),
    description: z.string().trim().max(CHALLENGE_LIMITS.descriptionMax),
    habitId: z.string().min(1),
    habitLabel: z.string().trim().min(1).max(CHALLENGE_LIMITS.habitMax),
    start: dayKey,
    end: dayKey,
    friends: z
      .array(z.string().uuid())
      .min(CHALLENGE_LIMITS.minMembers - 1)
      .max(CHALLENGE_LIMITS.maxMembers - 1),
  })
  .refine((d) => d.end >= d.start, { path: ['end'], message: 'fim antes do início' });
export type ChallengeDraft = z.infer<typeof challengeDraftSchema>;
