import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { Select } from '../../../components/ui/Select';
import { boardDays, relativeDayLabel } from '../../../lib/habits/board';
import { formatLongDay } from '../../../lib/habits/summary';

interface BoardDayPickerProps {
  today: string;
  /** Dias para trás (0 = hoje). */
  back: number;
  onChange: (back: number) => void;
  /** Celular: uma só lista (cabe numa linha com o resto do cabeçalho). */
  compact?: boolean;
}

const RELATIVE = [0, 1, 2] as const;

/** Rótulo de um dia do seletor: “Hoje”, “Ontem”, “Anteontem” ou “qui., 3 de dez.”. */
const labelOf = (back: number, date: string): string =>
  relativeDayLabel(back) ?? formatLongDay(date);

/**
 * Seletor do dia do Painel: Hoje | Ontem | Anteontem e uma lista com os dias até
 * `BOARD_MAX_DAYS_BACK` atrás; vale para todos os cartões.
 */
export function BoardDayPicker({ today, back, onChange, compact = false }: BoardDayPickerProps) {
  const days = boardDays(today);

  if (compact) {
    return (
      <Select
        aria-label="Dia do painel"
        value={back}
        options={days.map((date, i) => ({ value: i, label: labelOf(i, date) }))}
        className="min-w-0 flex-1"
        onChange={(e) => onChange(Number(e.target.value))}
      />
    );
  }

  const older = days.slice(RELATIVE.length);
  return (
    <div className="flex items-center gap-2">
      <SegmentedControl
        aria-label="Dia do painel"
        compact
        options={RELATIVE.map((i) => ({ value: String(i), label: labelOf(i, days[i]!) }))}
        value={String(back)}
        onChange={(value) => onChange(Number(value))}
      />
      <Select
        aria-label="Outro dia"
        value={back >= RELATIVE.length ? back : ''}
        options={[
          { value: '', label: 'Outro dia' },
          ...older.map((date, i) => ({
            value: i + RELATIVE.length,
            label: labelOf(i + RELATIVE.length, date),
          })),
        ]}
        className="w-menu"
        onChange={(e) => e.target.value !== '' && onChange(Number(e.target.value))}
      />
    </div>
  );
}
