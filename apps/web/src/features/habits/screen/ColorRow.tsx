import { useRef, useState, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import type { PaletteColor } from '@daily/shared';
import { ColorPicker } from '../../../components/ui/ColorPicker';
import { Popover } from '../../../components/ui/Popover';
import { cn } from '../../../lib/cn';
import { nextQuickIndex, quickColors } from '../../../lib/habits/screen';
import { HABIT_COLOR_CLASS, PALETTE_NAME } from '../../../lib/palette';

interface ColorRowProps {
  value: string;
  onChange: (color: PaletteColor) => void;
}

/**
 * Cartão de cor: o círculo multicolorido abre a paleta completa (`ColorPicker`); ao lado, uma
 * fileira curta com anel e check na escolhida. Setas andam na fileira (Home/End nas pontas).
 */
export function ColorRow({ value, onChange }: ColorRowProps) {
  const colors = quickColors(value);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const selected = colors.find((c) => c === value) ?? null;
  const tabStop = selected ?? colors[0];

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = nextQuickIndex(index, e.key, colors.length);
    if (next === null) return;
    e.preventDefault();
    refs.current[next]?.focus();
    onChange(colors[next]!);
  };

  return (
    <div className="flex items-center gap-3 rounded-card bg-surface p-3">
      <button
        type="button"
        aria-label="Todas as cores"
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        title="Todas as cores"
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
        className="palette-wheel size-touch shrink-0 rounded-full"
      />
      <span aria-hidden className="h-control-sm w-px shrink-0 bg-hover" />
      <div
        role="radiogroup"
        aria-label="Cor do hábito"
        className="flex min-w-0 flex-1 items-center justify-between gap-2"
      >
        {colors.map((color, index) => {
          const checked = color === selected;
          return (
            <button
              key={color}
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={PALETTE_NAME[color]}
              title={PALETTE_NAME[color]}
              data-color={color}
              tabIndex={color === tabStop ? 0 : -1}
              onClick={() => onChange(color)}
              onKeyDown={(e) => onKeyDown(e, index)}
              className={cn(
                'habit-bg inline-flex size-touch shrink-0 items-center justify-center rounded-full text-on-habit',
                HABIT_COLOR_CLASS[color],
                checked && 'ring-2 ring-fg ring-offset-2 ring-offset-surface',
              )}
            >
              {checked && <Check aria-hidden strokeWidth={3} className="size-icon-sm" />}
            </button>
          );
        })}
      </div>
      {anchor && (
        <Popover anchor={anchor} aria-label="Todas as cores" onClose={() => setAnchor(null)}>
          <div className="p-3">
            <ColorPicker
              label="Todas as cores"
              value={value}
              onChange={(color) => {
                onChange(color);
                setAnchor(null);
              }}
            />
          </div>
        </Popover>
      )}
    </div>
  );
}
