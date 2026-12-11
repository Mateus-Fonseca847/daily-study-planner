import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Download, Share2 } from 'lucide-react';
import type { Habit } from '@daily/shared';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { Select } from '../../../components/ui/Select';
import { parseDayKey } from '../../../lib/dates';
import { streaks, type HabitContext } from '../../../lib/habits';
import { monthConsistency, monthShareDays, recentMonths } from '../../../lib/habits/insights';
import {
  SHARE_FORMATS,
  shareCardSvg,
  type ShareFormat,
} from '../../../lib/habits/insights/share-card';
import { formatDays } from '../../../lib/stats/format';
import { useTheme } from '../../../lib/theme/theme-store';
import type { Theme } from '../../../lib/theme/theme';
import { HABIT_ICON_COMPONENT } from '../habit-icons';
import {
  canShareFile,
  download,
  embeddedFont,
  readShareColors,
  shareFileName,
  svgDataUrl,
  svgToPng,
} from './share-image';

const THEME_OPTIONS = [
  { value: 'dark', label: 'Escuro' },
  { value: 'light', label: 'Claro' },
] as const;

/** Meses oferecidos (o atual e os 11 anteriores). */
const MONTHS = 12;

const monthLabel = (month: string) => {
  const text = format(parseDayKey(`${month}-01`), "MMMM 'de' yyyy", { locale: ptBR });
  return text.charAt(0).toUpperCase() + text.slice(1);
};

interface ShareMonthDialogProps {
  habit: Habit;
  ctx: HabitContext;
  onClose: () => void;
}

/**
 * Compartilhar o mês: escolhe mês, formato e tema, mostra a pré-visualização (a imagem é só o que
 * aparece nela) e compartilha o PNG pela folha do sistema ou o salva.
 */
export function ShareMonthDialog({ habit, ctx, onClose }: ShareMonthDialogProps) {
  const currentTheme = useTheme((s) => s.theme);
  const months = useMemo(() => recentMonths(ctx.today, MONTHS), [ctx.today]);
  const [month, setMonth] = useState(months[0]!);
  const [transparent, setTransparent] = useState(false);
  const formatId: ShareFormat = transparent ? 'transparente' : 'adesivo';
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const [font, setFont] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const iconRef = useRef<HTMLSpanElement>(null);
  const [iconMarkup, setIconMarkup] = useState('');
  const monthId = useId();
  const transparentId = useId();
  const Icon = HABIT_ICON_COMPONENT[habit.icon];

  useEffect(() => {
    let alive = true;
    void embeddedFont().then((data) => alive && setFont(data));
    return () => {
      alive = false;
    };
  }, []);

  // O ícone vem do próprio componente (o mesmo do app), lido do DOM depois de desenhado.
  useEffect(() => {
    setIconMarkup(iconRef.current?.querySelector('svg')?.innerHTML ?? '');
  }, [habit.icon]);

  const colors = useMemo(() => readShareColors(theme, habit.color), [theme, habit.color]);
  const svg = useMemo(() => {
    const ratio = monthConsistency(habit, ctx, month);
    return shareCardSvg({
      format: formatId,
      month,
      monthLabel: monthLabel(month),
      habitName: habit.name,
      iconMarkup,
      days: monthShareDays(habit, ctx, month),
      consistency: ratio.percent === null ? '—' : `${ratio.percent}%`,
      streak: formatDays(streaks(habit, ctx).current),
      colors,
      fontDataUrl: font,
    });
  }, [habit, ctx, month, formatId, iconMarkup, colors, font]);

  const size = SHARE_FORMATS[formatId];
  const pngFile = async () => {
    const blob = await svgToPng(svg, size.width, size.height);
    return new File([blob], shareFileName(habit.name, month), { type: 'image/png' });
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setStatus(null);
    try {
      await action();
    } catch (error) {
      if ((error as Error).name !== 'AbortError')
        setStatus('Não deu para gerar a imagem. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  const share = () =>
    run(async () => {
      const file = await pngFile();
      if (!canShareFile(file)) {
        download(file, file.name);
        setStatus('Este aparelho não compartilha arquivos: a imagem foi baixada.');
        return;
      }
      await navigator.share({ files: [file], title: `${habit.name} — ${monthLabel(month)}` });
    });
  const save = () =>
    run(async () => {
      const file = await pngFile();
      download(file, file.name);
      setStatus('Imagem salva.');
    });
  const shareSupported = typeof navigator.share === 'function';

  return (
    <Modal
      title="Compartilhar o mês"
      onClose={onClose}
      footer={
        <>
          <Button variant={shareSupported ? 'secondary' : 'primary'} onClick={save} disabled={busy}>
            <Download aria-hidden strokeWidth={1.5} className="size-icon-sm" />
            Salvar imagem
          </Button>
          {shareSupported && (
            <Button onClick={share} disabled={busy}>
              <Share2 aria-hidden strokeWidth={1.5} className="size-icon-sm" />
              Compartilhar
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        <span ref={iconRef} hidden>
          <Icon aria-hidden />
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor={monthId} className="text-base text-muted">
            Mês
          </label>
          <Select
            id={monthId}
            aria-label="Mês"

            value={month}
            onChange={(e) => setMonth(e.target.value)}
            options={months.map((m) => ({ value: m, label: monthLabel(m) }))}
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <SegmentedControl
            aria-label="Tema da imagem"
            options={THEME_OPTIONS}
            value={theme}
            onChange={setTheme}
          />
        </div>
        <label
          htmlFor={transparentId}
          className="flex items-center gap-2 text-base coarse:min-h-touch"
        >
          <input
            id={transparentId}
            type="checkbox"
            checked={transparent}
            onChange={(e) => setTransparent(e.target.checked)}
            className="size-checkbox accent-accent-ink"
          />
          Fundo transparente
        </label>
        {/* Fundo do tema da imagem atrás da pré-visualização: o formato transparente fica legível. */}
        <div
          className="flex justify-center rounded-md border-hair p-4"
          style={{ backgroundColor: colors.bg }}
        >
          <img
            src={svgDataUrl(svg)}
            alt={`Pré-visualização: ${habit.name}, ${monthLabel(month)}`}
            data-testid="share-preview"
            data-format={formatId}
            className="h-share-preview w-auto max-w-full"
          />
        </div>
        <p className="text-sm text-muted">
          {formatId === 'adesivo'
            ? 'Um quadrado pequeno para o canto do story, só com o calendário do mês.'
            : 'Sem fundo, com constância e sequência. Escuro = texto claro, para fotos escuras.'}
        </p>
        {status && (
          <p role="status" className="text-sm text-fg">
            {status}
          </p>
        )}
      </div>
    </Modal>
  );
}
