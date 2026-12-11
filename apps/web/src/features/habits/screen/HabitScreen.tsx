import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { BellRing, Check, Repeat, Target, Trash2, X } from 'lucide-react';
import type { Habit, HabitSource } from '@daily/shared';
import { Button } from '../../../components/ui/Button';
import { DangerDialog } from '../../../components/ui/DangerDialog';
import { SelectField, TextField } from '../../../components/ui/Field';
import { MetaRow, MoreOptionsToggle } from '../../../components/ui/MetaRow';
import { Modal } from '../../../components/ui/Modal';
import { cn } from '../../../lib/cn';
import { deleteHabitWithUndo } from '../../../lib/data/actions';
import { useData } from '../../../lib/data/app-store';
import {
  applySource,
  editFromForm,
  emptyForm,
  formFromHabit,
  validateForm,
  type FormErrors,
  type HabitFormState,
  type RepeatMode,
} from '../../../lib/habits/form';
import { WEEKDAY_LABELS } from '../../../lib/habits/repeat';
import { formChanged } from '../../../lib/habits/screen';
import { useBackToClose } from '../../../lib/responsive/use-back-close';
import { usePhone, useReducedMotion } from '../../../lib/responsive/use-media';
import { useFocusScope } from '../../../lib/use-focus-scope';
import { useHabitModel } from '../useHabitModel';
import { ColorRow } from './ColorRow';
import { IconButton } from './IconButton';
import { HabitPreview } from './HabitPreview';
import { useExpandTransition } from './useExpandTransition';
import { usePageInert } from './usePageInert';

const SOURCE_OPTIONS = [
  { value: 'manual', label: 'Manual (eu registro)' },
  { value: 'agua', label: 'Água do dia' },
  { value: 'foco', label: 'Tempo de foco' },
] as const;

const TYPE_OPTIONS = [
  { value: 'check', label: 'Check (feito ou não)' },
  { value: 'quantidade', label: 'Quantidade (meta numérica)' },
] as const;

const REPEAT_OPTIONS = [
  { value: 'todo-dia', label: 'Todo dia' },
  { value: 'dias', label: 'Dias da semana' },
  { value: 'a-cada-n', label: 'A cada N dias' },
] as const;

const INPUT =
  'h-field min-w-0 rounded-md bg-hover px-2 text-base text-fg aria-invalid:outline-1 aria-invalid:outline-danger';

const RULE_CHANGE_NOTICE = 'A mudança vale a partir de hoje; o histórico não muda.';

interface HabitScreenProps {
  /** Hábito em edição; ausente = novo. */
  habit?: Habit | undefined;
  /** Elemento tocado para abrir (o cartão de onde a tela se expande e para onde o foco volta). */
  origin?: HTMLElement | undefined;
  onClose: () => void;
}

/**
 * Tela do hábito (criar, ver e editar): barra com fechar, título e salvar; pré-visualização com o
 * heatmap na cor escolhida; ícone + nome; fileira de cores; repetição, meta e “Mais opções”; excluir.
 * Abre saindo do cartão tocado e recolhe até ele ao fechar. Mesmos campos e regras do painel antigo.
 */
export function HabitScreen({ habit, origin, onClose }: HabitScreenProps) {
  const createHabit = useData((s) => s.createHabit);
  const updateHabit = useData((s) => s.updateHabit);
  const waterGoalMl = useData((s) => s.preferences.waterGoalMl);
  const { now, today, ctx } = useHabitModel();
  const phone = usePhone();
  const reducedMotion = useReducedMotion();

  const [initial] = useState<HabitFormState>(() =>
    habit ? formFromHabit(habit, today) : emptyForm(today),
  );
  const [form, setForm] = useState<HabitFormState>(initial);
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null);
  const editing = habit !== undefined;
  const ids = {
    title: useId(),
    name: useId(),
    nameError: useId(),
    repeat: useId(),
    target: useId(),
    reminder: useId(),
    more: useId(),
  };
  const set = <K extends keyof HabitFormState>(key: K, value: HabitFormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const panelRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const refs = useMemo(() => ({ panel: panelRef, content: contentRef, scrim: scrimRef }), []);
  const { close: animateClose } = useExpandTransition(origin ?? null, refs, reducedMotion);

  const finish = () => animateClose(onClose);
  // No celular, o “voltar” do aparelho fecha (a entrada do histórico sai e a tela recolhe).
  const requestClose = useBackToClose(phone, finish);
  const dirty = formChanged(initial, form);
  const dismiss = () => (dirty ? setConfirm('discard') : requestClose());

  usePageInert();
  useFocusScope(panelRef, { onEscape: dismiss, restoreTo: origin ?? null });

  const result = validateForm(form);
  const changesRule =
    editing && result.ok ? editFromForm(habit, result.draft, today).changesRule : false;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const checked = validateForm(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      if (checked.errors.name) nameRef.current?.focus();
      return;
    }
    if (habit) updateHabit(habit.id, editFromForm(habit, checked.draft, today).edit, now);
    else createHabit(checked.draft, now);
    requestClose();
  };

  const toggleDay = (day: number) =>
    set('days', form.days.includes(day) ? form.days.filter((d) => d !== day) : [...form.days, day]);
  const auto = form.source !== 'manual';

  const advancedError = Boolean(errors.since || errors.endsOn || errors.time || errors.unit);
  const [moreOpen, setMoreOpen] = useState(
    () => editing && (form.source !== 'manual' || form.timeOn || form.endsOn !== ''),
  );
  const showMore = moreOpen || advancedError;
  const title = editing ? habit.name : 'Novo hábito';

  return createPortal(
    <div className={cn('fixed inset-0 z-50', !phone && 'grid place-items-center p-4')}>
      <div ref={scrimRef} aria-hidden className="absolute inset-0 bg-scrim" onClick={dismiss} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ids.title}
        data-testid="habit-screen"
        style={{ transformOrigin: '0 0' }}
        className={cn(
          'relative flex flex-col overflow-hidden bg-raised',
          phone
            ? 'readable vv-box fixed pt-safe-top pr-safe-right pb-safe-bottom pl-safe-left'
            : 'max-h-modal-h w-full max-w-habit-screen rounded-habit-screen border-hair shadow-popover',
        )}
      >
        <div ref={contentRef} className="flex min-h-0 flex-1 flex-col">
          <header className="flex h-topbar-compact shrink-0 items-center gap-2 border-b-hair px-sheet-x">
            <Button variant="tile" size="xs" aria-label="Fechar" onClick={dismiss}>
              <X aria-hidden strokeWidth={1.5} className="size-icon-sm" />
            </Button>
            <h2
              id={ids.title}
              className="min-w-0 flex-1 truncate text-center text-title font-semibold tracking-tight"
            >
              {title}
            </h2>
            <button
              type="submit"
              form="habit-form"
              aria-label={editing ? 'Salvar' : 'Criar hábito'}
              title={editing ? 'Salvar' : 'Criar hábito'}
              className="inline-flex size-control-sm shrink-0 items-center justify-center rounded-full bg-accent text-accent-fg coarse:size-touch"
            >
              <Check aria-hidden strokeWidth={2.5} className="size-icon-sm" />
            </button>
          </header>

          <form
            id="habit-form"
            onSubmit={submit}
            noValidate
            className="scroll-body flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-sheet-x py-4"
          >
            <HabitPreview habit={habit} color={form.color} ctx={ctx} today={today} />

            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-3">
                <IconButton
                  icon={form.icon}
                  color={form.color}
                  onChange={(icon) => set('icon', icon)}
                />
                <label htmlFor={ids.name} className="sr-only">
                  Nome
                </label>
                <input
                  ref={nameRef}
                  id={ids.name}
                  {...(editing ? {} : { 'data-autofocus': true })}
                  placeholder="Nome do hábito"
                  value={form.name}
                  maxLength={80}
                  enterKeyHint="done"
                  aria-invalid={errors.name ? true : undefined}
                  aria-describedby={errors.name ? ids.nameError : undefined}
                  onChange={(e) => set('name', e.target.value)}
                  className="h-touch min-w-0 flex-1 rounded-full bg-surface px-4 text-md text-fg placeholder:text-subtle aria-invalid:outline-1 aria-invalid:outline-danger"
                />
              </div>
              {errors.name && (
                <p id={ids.nameError} className="pl-touch text-sm text-danger">
                  {errors.name}
                </p>
              )}
            </div>

            <ColorRow value={form.color} onChange={(color) => set('color', color)} />

            <div className="flex flex-col gap-3 rounded-card bg-surface p-3">
              <MetaRow icon={Repeat} label="Repetição" htmlFor={ids.repeat}>
                <select
                  id={ids.repeat}
                  value={form.repeatMode}
                  onChange={(e) => set('repeatMode', e.target.value as RepeatMode)}
                  className={INPUT}
                >
                  {REPEAT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {form.repeatMode === 'dias' && (
                  <div className="flex w-full flex-col gap-1">
                    <div role="group" aria-label="Dias da semana" className="flex flex-wrap gap-2">
                      {WEEKDAY_LABELS.map((label, day) => (
                        <button
                          key={label}
                          type="button"
                          aria-pressed={form.days.includes(day)}
                          onClick={() => toggleDay(day)}
                          className={cn(
                            'h-control rounded-full px-3 text-sm font-medium uppercase coarse:h-touch',
                            form.days.includes(day)
                              ? 'bg-accent text-accent-fg'
                              : 'bg-hover text-soft',
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {errors.days && (
                      <p role="alert" className="text-sm text-danger">
                        {errors.days}
                      </p>
                    )}
                  </div>
                )}
                {form.repeatMode === 'a-cada-n' && (
                  <TextField
                    label="Intervalo (dias)"
                    inputMode="numeric"
                    value={form.interval}
                    error={errors.interval}
                    onChange={(e) => set('interval', e.target.value)}
                  />
                )}
              </MetaRow>

              {form.type === 'quantidade' && (
                <MetaRow icon={Target} label="Meta do dia" htmlFor={ids.target}>
                  <input
                    id={ids.target}
                    inputMode="decimal"
                    value={form.target}
                    aria-invalid={errors.target ? true : undefined}
                    onChange={(e) => set('target', e.target.value)}
                    className={cn(INPUT, 'w-panel-label')}
                  />
                  <span className="text-base text-muted">{form.unit}</span>
                  {errors.target && <p className="w-full text-sm text-danger">{errors.target}</p>}
                </MetaRow>
              )}

              <MetaRow icon={BellRing} label="Lembrete" htmlFor={ids.reminder}>
                <label className="flex items-center gap-2 text-base coarse:min-h-touch">
                  <input
                    type="checkbox"
                    checked={form.reminderOn}
                    onChange={(e) => set('reminderOn', e.target.checked)}
                    className="size-checkbox accent-accent-ink"
                  />
                  Lembrar às
                </label>
                <input
                  id={ids.reminder}
                  type="time"
                  aria-label="Horário do lembrete"
                  value={form.reminderTime}
                  disabled={!form.reminderOn}
                  aria-invalid={errors.reminderTime ? true : undefined}
                  onChange={(e) => set('reminderTime', e.target.value)}
                  className={INPUT}
                />
                {errors.reminderTime && (
                  <p className="w-full text-sm text-danger">{errors.reminderTime}</p>
                )}
              </MetaRow>

              <MoreOptionsToggle
                open={showMore}
                controls={ids.more}
                onToggle={() => setMoreOpen((open) => !open)}
              />
              {showMore && (
                <div id={ids.more} className="flex flex-col gap-4">
                  <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
                    <SelectField
                      label="Fonte"
                      value={form.source}
                      disabled={editing}
                      options={SOURCE_OPTIONS}
                      onChange={(e) =>
                        setForm(applySource(form, e.target.value as HabitSource, waterGoalMl))
                      }
                    />
                    <SelectField
                      label="Tipo"
                      value={form.type}
                      disabled={editing || auto}
                      options={TYPE_OPTIONS}
                      onChange={(e) => set('type', e.target.value as HabitFormState['type'])}
                    />
                  </div>
                  {form.type === 'quantidade' && (
                    <TextField
                      label="Unidade"
                      value={form.unit}
                      disabled={auto}
                      placeholder="ml, min, vezes"
                      error={errors.unit}
                      onChange={(e) => set('unit', e.target.value)}
                    />
                  )}
                  <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
                    <TextField
                      label="Início"
                      type="date"
                      value={form.since}
                      disabled={editing}
                      error={errors.since}
                      onChange={(e) => set('since', e.target.value)}
                    />
                    <TextField
                      label="Fim (opcional)"
                      type="date"
                      value={form.endsOn}
                      error={errors.endsOn}
                      onChange={(e) => set('endsOn', e.target.value)}
                    />
                  </div>
                  <label className="flex items-center gap-2 text-base coarse:min-h-touch">
                    <input
                      type="checkbox"
                      checked={form.timeOn}
                      onChange={(e) => set('timeOn', e.target.checked)}
                      className="size-checkbox accent-accent-ink"
                    />
                    Definir horário
                  </label>
                  {form.timeOn && (
                    <div className="grid grid-cols-2 gap-4">
                      <TextField
                        label="Início do horário"
                        type="time"
                        value={form.timeStart}
                        error={errors.time}
                        onChange={(e) => set('timeStart', e.target.value)}
                      />
                      <TextField
                        label="Duração (min)"
                        inputMode="numeric"
                        value={form.duration}
                        onChange={(e) => set('duration', e.target.value)}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {changesRule && (
              <p role="status" className="rounded-md bg-accent-soft px-3 py-2 text-sm text-fg">
                {RULE_CHANGE_NOTICE}
              </p>
            )}

            {editing && (
              <Button variant="danger" className="self-center" onClick={() => setConfirm('delete')}>
                <Trash2 aria-hidden strokeWidth={1.5} className="size-icon-sm" />
                Excluir hábito
              </Button>
            )}
          </form>
        </div>
      </div>

      {confirm === 'discard' && (
        <Modal
          title="Descartar alterações?"
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button variant="secondary" data-autofocus onClick={() => setConfirm(null)}>
                Continuar editando
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setConfirm(null);
                  requestClose();
                }}
              >
                Descartar
              </Button>
            </>
          }
        >
          <p className="pb-2 text-md text-soft">O que você mudou nesta tela não será salvo.</p>
        </Modal>
      )}
      {confirm === 'delete' && habit && (
        <DangerDialog
          title="Excluir hábito?"
          confirmLabel="Excluir"
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            deleteHabitWithUndo(habit.id);
            requestClose();
          }}
        >
          <p>
            “{habit.name}” e o histórico de marcações somem. Dá para desfazer por alguns segundos.
          </p>
        </DangerDialog>
      )}
    </div>,
    document.body,
  );
}
