import type { ReactNode } from 'react';
import { Bot, CalendarOff, Check, Circle, Moon, Plus, type LucideIcon } from 'lucide-react';
import type { Habit } from '@daily/shared';
import { cn } from '../../../lib/cn';
import { useData } from '../../../lib/data/app-store';
import type { HabitContext } from '../../../lib/habits';
import {
  boardAction,
  dayPhrase,
  progressText,
  type BoardAction,
  type BoardActionKind,
} from '../../../lib/habits/board';
import { formatAmount } from '../../../lib/habits/summary';
import { useWaterDay } from '../../water/useWaterDay';

const KIND_TEXT: Record<BoardActionKind, string> = {
  marcar: 'Marcar',
  somar: 'Somar',
  feito: 'Feito',
  descanso: 'Descanso',
  'nao-agendado': 'Não agendado',
  automatico: 'Automático',
};

const KIND_ICON: Record<BoardActionKind, LucideIcon> = {
  marcar: Circle,
  somar: Plus,
  feito: Check,
  descanso: Moon,
  'nao-agendado': CalendarOff,
  automatico: Bot,
};

/** Preenchimento × tinta de cada estado (tokens semânticos; “feito” usa a cor do hábito). */
const KIND_CLASS: Record<BoardActionKind, string> = {
  marcar: 'bg-chart-track-strong text-fg',
  somar: 'bg-chart-track-strong text-fg',
  feito: 'habit-bg text-on-habit',
  descanso: 'bg-surface text-soft',
  'nao-agendado': 'border-hair text-muted',
  automatico: 'bg-chart-track text-soft',
};

interface BoardCheckProps {
  habit: Habit;
  date: string;
  ctx: HabitContext;
  now: Date;
  cupMl: number;
  /** Linha única do cartão `mini`: o nome vai dentro do botão. */
  inline?: ReactNode;
  className?: string;
}

/**
 * Texto visível do botão: o estado (“Marcar”, “Feito”…) ou, nos hábitos com meta, o progresso
 * (“1,5 de 3 L”), que cabe melhor em cartões estreitos; o passo (“+250 ml”) fica no ícone +, no
 * `title` e no rótulo acessível.
 */
function visibleText(habit: Habit, action: BoardAction): string {
  return action.progress ? progressText(habit, action.progress) : KIND_TEXT[action.kind];
}

/** Dica do passo: “Somar 250 ml”. */
function stepHint(habit: Habit, action: BoardAction): string | undefined {
  if (action.step === null || !action.enabled) return undefined;
  return `Somar ${formatAmount(action.step, habit.source === 'agua' ? 'ml' : habit.unit)}`;
}

interface ButtonViewProps extends BoardCheckProps {
  action: BoardAction;
  label: string;
  checkbox: boolean;
  onPress: () => void;
}

function ButtonView({
  habit,
  action,
  label,
  checkbox,
  onPress,
  inline,
  className,
}: ButtonViewProps) {
  const Icon = KIND_ICON[action.kind];
  return (
    <button
      type="button"
      role={checkbox ? 'checkbox' : undefined}
      aria-checked={checkbox ? action.done : undefined}
      aria-label={label}
      title={stepHint(habit, action)}
      aria-disabled={action.enabled ? undefined : true}
      data-state={action.kind}
      onClick={() => action.enabled && onPress()}
      className={cn(
        'flex h-touch w-full min-w-0 shrink-0 items-center rounded-lg font-medium',
        inline === undefined ? 'gap-2 px-3 text-md' : 'gap-1.5 px-2 text-sm',
        KIND_CLASS[action.kind],
        !action.enabled && 'cursor-default',
        className,
      )}
    >
      <Icon
        aria-hidden
        strokeWidth={action.kind === 'feito' ? 3 : 1.75}
        className="size-icon shrink-0"
      />
      {inline ?? <span className="truncate tabular-nums">{visibleText(habit, action)}</span>}
    </button>
  );
}

/** Água: soma o copo padrão no dia escolhido (com “Desfazer”), pelas mesmas regras da tela de água. */
function WaterCheck(props: BoardCheckProps & { action: BoardAction }) {
  const water = useWaterDay(props.date);
  const { habit, action, date, ctx, cupMl } = props;
  const progress = action.progress ? progressText(habit, action.progress) : '';
  const label = `Somar ${cupMl} ml de água ${dayPhrase(date, ctx.today)} (${progress}${
    action.done ? ', meta cumprida' : ''
  })`;
  return (
    <ButtonView
      {...props}
      action={{ ...action, enabled: action.enabled && water.editable }}
      label={label}
      checkbox={false}
      onPress={() => void water.addCup()}
    />
  );
}

/**
 * Botão grande da base do cartão: Marcar / Feito / Descanso / Não agendado (sempre ícone e texto).
 * Manuais gravam na hora (otimista, sem aviso ao desmarcar); a água soma o copo padrão.
 */
export function BoardCheck(props: BoardCheckProps) {
  const { habit, date, ctx, now, cupMl } = props;
  const setHabitValue = useData((s) => s.setHabitValue);
  const action = boardAction(habit, date, ctx, cupMl);
  const when = dayPhrase(date, ctx.today);

  if (habit.source === 'agua' && action.kind !== 'nao-agendado') {
    return <WaterCheck {...props} action={action} />;
  }

  const progress = action.progress ? ` (${progressText(habit, action.progress)})` : '';
  const label =
    action.kind === 'nao-agendado'
      ? `${habit.name}: não agendado ${when}`
      : action.kind === 'automatico' || (action.kind === 'feito' && habit.source !== 'manual')
        ? `${habit.name}: ${KIND_TEXT[action.kind].toLowerCase()} ${when}${progress}`
        : action.kind === 'somar' && action.step !== null
          ? `Somar ${formatAmount(action.step, habit.unit)} em ${habit.name} ${when}${progress}`
          : `${habit.name}: feito ${when}${action.kind === 'descanso' ? ' (dia de descanso)' : ''}${progress}`;
  const checkbox = habit.source === 'manual' && (habit.type === 'check' || action.kind !== 'somar');

  return (
    <ButtonView
      {...props}
      action={action}
      label={label}
      checkbox={checkbox && action.kind !== 'nao-agendado'}
      onPress={() => {
        if (action.next !== null) setHabitValue(habit.id, date, action.next, now);
      }}
    />
  );
}
