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
import { useSocial } from '../../../lib/social/social-store';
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

const FORMAT_OPTIONS = [
  { value: 'story', label: 'Story' },
  { value: 'square', label: 'Quadrado' },
] as const;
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
 * aparece nela) e compartilha o PNG pela folha do sistema ou baixa PNG e SVG.
 */
export function ShareMonthDialog({ habit, ctx, onClose }: ShareMonthDialogProps) {
  const currentTheme = useTheme((s) => s.theme);
  const username = useSocial((s) => s.profile?.username ?? null);
  const months = useMemo(() => recentMonths(ctx.today, MONTHS), [ctx.today]);
  const [month, setMonth] = useState(months[0]!);
  const [formatId, setFormat] = useState<ShareFormat>('story');
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const [showHandle, setShowHandle] = useState(false);
  const [font, setFont] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const iconRef = useRef<HTMLSpanElement>(null);
  const [iconMarkup, setIconMarkup] = useState('');
  const ids = { month: useId(), handle: useId() };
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
      handle: showHandle && username ? `@${username}` : null,
      colors: readShareColors(theme, habit.color),
      fontDataUrl: font,
    });
  }, [habit, ctx, month, formatId, iconMarkup, showHandle, username, theme, font]);

  const size = SHARE_FORMATS[formatId];
  const pngFile = async () => {
    const blob = await svgToPng(svg, size.width, size.height);
    return new File([blob], shareFileName(habit.name, month, 'png'), { type: 'image/png' });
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
  const savePng = () =>
    run(async () => {
      const file = await pngFile();
      download(file, file.name);
      setStatus('Imagem PNG baixada.');
    });
  const saveSvg = () => {
    download(new Blob([svg], { type: 'image/svg+xml' }), shareFileName(habit.name, month, 'svg'));
    setStatus('Imagem SVG baixada.');
  };
  const shareSupported = typeof navigator.share === 'function';

  return (
    <Modal
      title="Compartilhar o mês"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={saveSvg} disabled={busy}>
            <Download aria-hidden strokeWidth={1.5} className="size-icon-sm" />
            Baixar SVG
          </Button>
          <Button
            variant={shareSupported ? 'secondary' : 'primary'}
            onClick={savePng}
            disabled={busy}
          >
            <Download aria-hidden strokeWidth={1.5} className="size-icon-sm" />
            Baixar PNG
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
          <label htmlFor={ids.month} className="text-base text-muted">
            Mês
          </label>
          <Select
            id={ids.month}
            aria-label="Mês"

            value={month}
            onChange={(e) => setMonth(e.target.value)}
            options={months.map((m) => ({ value: m, label: monthLabel(m) }))}
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <SegmentedControl
            aria-label="Formato"
            options={FORMAT_OPTIONS}
            value={formatId}
            onChange={setFormat}
          />
          <SegmentedControl
            aria-label="Tema da imagem"
            options={THEME_OPTIONS}
            value={theme}
            onChange={setTheme}
          />
        </div>
        {username && (
          <label
            htmlFor={ids.handle}
            className="flex items-center gap-2 text-base coarse:min-h-touch"
          >
            <input
              id={ids.handle}
              type="checkbox"
              checked={showHandle}
              onChange={(e) => setShowHandle(e.target.checked)}
              className="size-checkbox accent-accent-ink"
            />
            Mostrar meu @
          </label>
        )}
        <img
          src={svgDataUrl(svg)}
          alt={`Pré-visualização: ${habit.name}, ${monthLabel(month)}`}
          data-testid="share-preview"
          data-format={formatId}
          className="mx-auto h-share-preview w-auto max-w-full rounded-md border-hair"
        />
        <p className="text-sm text-muted">
          A imagem contém só o que aparece acima
          {username ? '; o seu @ só entra se você marcar' : ''}.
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
