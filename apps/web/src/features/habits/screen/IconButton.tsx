import { useState } from 'react';
import { HABIT_ICONS, type HabitIcon } from '@daily/shared';
import { Popover } from '../../../components/ui/Popover';
import { cn } from '../../../lib/cn';
import { habitColorClass, HABIT_ICON_COMPONENT, HABIT_ICON_LABEL } from '../habit-icons';

interface IconButtonProps {
  icon: HabitIcon;
  color: string;
  onChange: (icon: HabitIcon) => void;
}

/** Botão redondo do ícone (na cor do hábito); abre o seletor de ícones. */
export function IconButton({ icon, color, onChange }: IconButtonProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const Current = HABIT_ICON_COMPONENT[icon];

  return (
    <>
      <button
        type="button"
        aria-label={`Ícone: ${HABIT_ICON_LABEL[icon]}`}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        title="Escolher ícone"
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
        className={cn(
          'habit-bg inline-flex size-touch shrink-0 items-center justify-center rounded-full text-on-habit',
          habitColorClass(color),
        )}
      >
        <Current aria-hidden strokeWidth={1.75} className="size-icon" />
      </button>
      {anchor && (
        <Popover anchor={anchor} aria-label="Ícone" onClose={() => setAnchor(null)}>
          <div role="radiogroup" aria-label="Ícone" className="grid w-max grid-cols-4 gap-2 p-3">
            {HABIT_ICONS.map((option) => {
              const Icon = HABIT_ICON_COMPONENT[option];
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={icon === option}
                  aria-label={HABIT_ICON_LABEL[option]}
                  title={HABIT_ICON_LABEL[option]}
                  onClick={() => {
                    onChange(option);
                    setAnchor(null);
                  }}
                  className={cn(
                    'inline-flex size-control items-center justify-center rounded-full coarse:size-touch',
                    icon === option ? 'bg-accent text-accent-fg' : 'bg-surface text-soft',
                  )}
                >
                  <Icon aria-hidden strokeWidth={1.5} className="size-icon" />
                </button>
              );
            })}
          </div>
        </Popover>
      )}
    </>
  );
}
