import { useEffect, useId, useRef, useState } from 'react';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { ImagePlus } from 'lucide-react';
import {
  CHALLENGE_LIMITS,
  REPORT_DETAIL_MAX,
  REPORT_REASONS,
  type ReportReason,
} from '@daily/shared';
import { Button } from '../../components/ui/Button';
import { Checkbox } from '../../components/ui/Checkbox';
import { SelectField, TextAreaField } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { useChallenges, syncCheckins } from '../../lib/challenges/challenges-store';
import { renderChallengePhoto } from '../../lib/challenges/photo';
import type { ChallengeSummary, FeedPost } from '../../lib/challenges/repository';
import { SocialError } from '../../lib/social/errors';
import { useFriends } from '../../lib/social/friends-store';
import { useToasts } from '../../lib/toast-store';
import { friendlyError } from '../friends/FriendsGate';
import { REPORT_LIMIT_MESSAGE, REPORT_SENT_MESSAGE } from '../friends/ReportDialog';
import { useHabitModel } from '../habits/useHabitModel';
import { handleOf } from './ChallengeAvatar';

const toast = (message: string) => useToasts.getState().push({ message });

/** Escolher uma foto: valida e recodifica (WebP, até 1080 px, 400 KB) e mostra a prévia. */
export function usePhotoPicker() {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const pick = (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    renderChallengePhoto(file)
      .then((out) => {
        setBlob(out);
        setPreview(URL.createObjectURL(out));
      })
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : 'Esta imagem não pode ser usada.'),
      )
      .finally(() => setBusy(false));
  };
  const clear = () => {
    setBlob(null);
    setPreview(null);
  };
  return { blob, preview, error, busy, pick, clear };
}

/** Botão de arquivo acessível (o input fica escondido; o botão abre a escolha). */
export function PhotoField({
  label,
  picker,
}: {
  label: string;
  picker: ReturnType<typeof usePhotoPicker>;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm text-muted">{label}</span>
      {picker.preview && (
        <img
          src={picker.preview}
          alt="Prévia da foto"
          className="max-h-feed-photo w-full rounded-md object-cover"
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={picker.busy} onClick={() => input.current?.click()}>
          <ImagePlus aria-hidden strokeWidth={1.5} className="size-icon-sm" />
          {picker.busy ? 'Preparando…' : picker.preview ? 'Trocar foto' : 'Escolher foto'}
        </Button>
        {picker.preview && (
          <Button variant="outline" onClick={picker.clear}>
            Tirar foto
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label={label}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          picker.pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {picker.error && (
        <p role="alert" className="text-md text-danger">
          {picker.error}
        </p>
      )}
    </div>
  );
}

/** Publicar o registro de hoje: foto opcional e legenda (até 200). */
export function PostComposer({
  challenge,
  day,
  onClose,
  onPublished,
}: {
  challenge: ChallengeSummary;
  day: string;
  onClose: () => void;
  onPublished: () => void;
}) {
  const picker = usePhotoPicker();
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const publish = useChallenges((s) => s.publish);
  const counterId = useId();
  const empty = !picker.blob && caption.trim() === '';

  const submit = () => {
    setBusy(true);
    setError(null);
    // O registro do dia sai do hábito marcado: publica antes, se ainda não foi.
    syncCheckins()
      .then(() => publish(challenge.id, day, caption, picker.blob))
      .then(() => {
        toast('Registro publicado');
        onPublished();
        onClose();
      })
      .catch((e: unknown) => {
        setError(friendlyError(e));
        setBusy(false);
      });
  };

  return (
    <Modal
      title="Publicar registro"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={busy || picker.busy || empty}>
            {busy ? 'Publicando…' : 'Publicar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-md text-soft">
          Hábito do desafio:{' '}
          <strong className="font-semibold text-fg">{challenge.myHabit ?? challenge.habit}</strong>.
          Só participantes veem o registro.
        </p>
        <PhotoField label="Foto (opcional)" picker={picker} />
        <div className="flex flex-col gap-1">
          <TextAreaField
            label="Legenda"
            value={caption}
            maxLength={CHALLENGE_LIMITS.captionMax}
            onChange={(e) => setCaption(e.target.value)}
            aria-describedby={counterId}
          />
          <p id={counterId} className="self-end text-sm text-muted">
            {caption.trim().length}/{CHALLENGE_LIMITS.captionMax}
          </p>
        </div>
        {error && (
          <p role="alert" className="text-md text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

/** Denunciar um registro: os motivos do Prompt 16; vai para a mesma fila de moderação. */
export function PostReportDialog({ post, onClose }: { post: FeedPost; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reportPost = useChallenges((s) => s.reportPost);
  const name = useId();

  const submit = () => {
    if (!reason) return;
    setBusy(true);
    setError(null);
    reportPost(post.id, reason, detail)
      .then(() => {
        toast(REPORT_SENT_MESSAGE);
        onClose();
      })
      .catch((e: unknown) => {
        setError(
          e instanceof SocialError && e.kind === 'limite' ? REPORT_LIMIT_MESSAGE : friendlyError(e),
        );
        setBusy(false);
      });
  };

  return (
    <Modal
      title="Denunciar registro"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={!reason || busy}>
            {busy ? 'Enviando…' : 'Enviar denúncia'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-md text-soft">
          A denúncia do registro de {handleOf(post.person)} é analisada pela equipe do Daily.
          Ninguém fica sabendo quem denunciou.
        </p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm text-muted">Motivo</legend>
          {REPORT_REASONS.map((r) => (
            <label key={r.value} className="flex items-center gap-3 text-md coarse:min-h-touch">
              <input
                type="radio"
                name={name}
                value={r.value}
                checked={reason === r.value}
                onChange={() => setReason(r.value)}
                className="size-checkbox shrink-0 accent-accent-ink"
              />
              {r.label}
            </label>
          ))}
        </fieldset>
        <TextAreaField
          label="Detalhes (opcional)"
          value={detail}
          maxLength={REPORT_DETAIL_MAX - 100}
          onChange={(e) => setDetail(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-md text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

/** Amigos para marcar (convidar). `exclude`: quem já está no desafio ou convidado. */
export function FriendPicker({
  selected,
  onChange,
  exclude = [],
}: {
  selected: readonly string[];
  onChange: (ids: string[]) => void;
  exclude?: readonly string[];
}) {
  const phase = useFriends((s) => s.phase);
  const friends = useFriends((s) => s.lists.friends);
  const load = useFriends((s) => s.load);
  useEffect(() => {
    if (phase === 'idle') void load();
  }, [phase, load]);
  const options = friends.filter((f) => !exclude.includes(f.id));
  const max = CHALLENGE_LIMITS.maxMembers - 1;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm text-muted">
        Amigos ({selected.length}/{max})
      </legend>
      {phase === 'loading' && friends.length === 0 ? (
        <SkeletonRows label="Carregando amigos…" />
      ) : options.length === 0 ? (
        <p className="text-md text-muted">Nenhum amigo disponível para convidar.</p>
      ) : (
        <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
          {options.map((f) => (
            <Checkbox
              key={f.id}
              plain
              label={`${f.displayName} (@${f.username})`}
              checked={selected.includes(f.id)}
              disabled={!selected.includes(f.id) && selected.length >= max}
              onChange={(e) =>
                onChange(
                  e.target.checked ? [...selected, f.id] : selected.filter((x) => x !== f.id),
                )
              }
            />
          ))}
        </div>
      )}
    </fieldset>
  );
}

/** Quem criou convida mais amigos. */
export function InviteFriendsDialog({
  challenge,
  exclude,
  onClose,
  onInvited,
}: {
  challenge: ChallengeSummary;
  exclude: readonly string[];
  onClose: () => void;
  onInvited: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const invite = useChallenges((s) => s.invite);

  const submit = async () => {
    setBusy(true);
    let ok = 0;
    let lastError: unknown = null;
    for (const id of selected) {
      try {
        await invite(challenge.id, id);
        ok += 1;
      } catch (e) {
        lastError = e;
      }
    }
    setBusy(false);
    if (ok > 0) toast(ok === 1 ? 'Convite enviado' : `${ok} convites enviados`);
    if (lastError) toast(friendlyError(lastError));
    onInvited();
    onClose();
  };

  return (
    <Modal
      title="Convidar amigos"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={() => void submit()} disabled={busy || selected.length === 0}>
            {busy ? 'Enviando…' : 'Convidar'}
          </Button>
        </>
      }
    >
      <FriendPicker selected={selected} onChange={setSelected} exclude={exclude} />
    </Modal>
  );
}

/** Hábitos ativos deste aparelho, para vincular ao desafio. */
export function useHabitOptions() {
  const { habits } = useHabitModel();
  return habits.filter((h) => h.archivedAt === null).map((h) => ({ value: h.id, label: h.name }));
}

/** Aceitar um convite: escolher qual hábito seu conta no desafio. */
export function AcceptInviteDialog({
  challenge,
  onClose,
}: {
  challenge: ChallengeSummary;
  onClose: () => void;
}) {
  const options = useHabitOptions();
  const [habitId, setHabitId] = useState(options[0]?.value ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const respond = useChallenges((s) => s.respond);
  const habit = options.find((o) => o.value === habitId);

  const submit = () => {
    if (!habit) return;
    setBusy(true);
    setError(null);
    respond(challenge, true, {
      id: habit.value,
      label: habit.label.slice(0, CHALLENGE_LIMITS.habitMax),
    })
      .then(() => {
        toast(`Você entrou em “${challenge.name}”`);
        onClose();
      })
      .catch((e: unknown) => {
        setError(friendlyError(e));
        setBusy(false);
      });
  };

  return (
    <Modal
      title={`Entrar em “${challenge.name}”`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={busy || !habit}>
            {busy ? 'Entrando…' : 'Entrar no desafio'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-md text-soft">
          Hábito do desafio: <strong className="font-semibold text-fg">{challenge.habit}</strong>.
          Escolha qual hábito seu conta: ao marcá-lo, o dia entra no ranking.
        </p>
        {options.length === 0 ? (
          <p className="text-md text-muted">Crie um hábito em Hábitos para poder participar.</p>
        ) : (
          <SelectField
            label="Seu hábito"
            options={options}
            value={habitId}
            onChange={(e) => setHabitId(e.target.value)}
          />
        )}
        {error && (
          <p role="alert" className="text-md text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
