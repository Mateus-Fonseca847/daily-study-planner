import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { LoadingRegion, Skeleton } from '../../components/ui/Skeleton';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Flag, LogOut, MoreHorizontal, Repeat, TriangleAlert, UserPlus, X } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { DangerDialog } from '../../components/ui/DangerDialog';
import { Menu, type MenuItem } from '../../components/ui/Menu';
import { useChallenges } from '../../lib/challenges/challenges-store';
import { challengePhase, checkinWindow, periodDays, periodLine } from '../../lib/challenges/period';
import type {
  ChallengeDetail,
  ChallengeSummary,
  FeedPage,
  FeedPost,
  RankingRow,
} from '../../lib/challenges/repository';
import { cn } from '../../lib/cn';
import { parseDayKey } from '../../lib/dates';
import { useToasts } from '../../lib/toast-store';
import { friendlyError } from '../friends/FriendsGate';
import { ExpandingSheet, useExpandingSheet } from '../habits/screen/ExpandingSheet';
import { ChallengeAvatar, handleOf, nameOf } from './ChallengeAvatar';
import { InviteFriendsDialog, PostComposer, PostReportDialog } from './dialogs';
import { FeedPanel } from './FeedPanel';
import { RankingPanel } from './RankingPanel';
import { useSwipeTabs } from './useSwipeTabs';

const toast = (message: string) => useToasts.getState().push({ message });
const TABS = ['Ranking', 'Registros'] as const;
const dayText = (day: string) => format(parseDayKey(day), "d 'de' MMM", { locale: ptBR });

interface ChallengeScreenProps {
  challenge: ChallengeSummary;
  today: string;
  origin: HTMLElement | undefined;
  onClose: () => void;
}

type Overlay =
  | { kind: 'publicar' }
  | { kind: 'convidar' }
  | { kind: 'sair' }
  | { kind: 'encerrar' }
  | { kind: 'denunciar'; post: FeedPost }
  | { kind: 'apagar'; post: FeedPost }
  | { kind: 'remover'; row: RankingRow }
  | null;

/**
 * Tela do desafio: sai do cartão (a mesma transição da tela do hábito). No topo, quem participa,
 * nome, descrição, período e hábito; embaixo, Ranking e Registros em abas deslizantes (arrastar,
 * rolar ou tocar no nome); no desktop largo, lado a lado.
 */
export function ChallengeScreen({
  challenge: initial,
  today,
  origin,
  onClose,
}: ChallengeScreenProps) {
  const sheet = useExpandingSheet({ origin, onClose });
  const titleId = useId();
  const tabIds = [useId(), useId()];
  const panelIds = [useId(), useId()];
  const scrollerRef = useRef<HTMLDivElement>(null);
  const { active, goTo } = useSwipeTabs(scrollerRef, TABS.length);
  const store = useChallenges.getState;
  const loadAvatars = useChallenges((s) => s.loadAvatars);

  const [detail, setDetail] = useState<ChallengeDetail | null>(null);
  const [detailError, setDetailError] = useState<unknown>(null);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [more, setMore] = useState(false);
  const [feedLoaded, setFeedLoaded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [overlay, setOverlay] = useState<Overlay>(null);
  const challenge = detail?.challenge ?? initial;

  // As fotos são `blob:` só desta tela: somem ao fechar.
  const urlsRef = useRef<string[]>([]);
  useEffect(() => () => urlsRef.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const fetchPhotos = useCallback(
    async (list: FeedPost[]) => {
      const paths = list.flatMap((p) => (p.photoPath ? [p.photoPath] : []));
      if (paths.length === 0) return;
      try {
        const blobs = await store().media(paths);
        setPhotos((prev) => {
          const next = { ...prev };
          for (const [path, blob] of blobs) {
            next[path] = URL.createObjectURL(blob);
            urlsRef.current.push(next[path]);
          }
          return next;
        });
      } catch {
        /* sem as fotos: os registros aparecem sem elas */
      }
    },
    [store],
  );

  const apply = useCallback(
    ([d, page]: [ChallengeDetail, FeedPage]) => {
      setDetail(d);
      setDetailError(null);
      setPosts(page.posts);
      setMore(page.more);
      setFeedLoaded(true);
      void loadAvatars([...d.ranking.map((r) => r.person), ...page.posts.map((p) => p.person)]);
      void fetchPhotos(page.posts);
    },
    [loadAvatars, fetchPhotos],
  );
  const fetchAll = useCallback(
    () => Promise.all([store().detail(initial.id), store().feed(initial.id)]),
    [initial.id, store],
  );
  const refresh = useCallback(
    () =>
      fetchAll()
        .then(apply)
        .catch((e: unknown) => setDetailError(e)),
    [fetchAll, apply],
  );

  useEffect(() => {
    fetchAll()
      .then(apply)
      .catch((e: unknown) => setDetailError(e));
  }, [fetchAll, apply]);

  const loadMore = () => {
    const last = posts[posts.length - 1];
    if (!last) return;
    setLoadingMore(true);
    store()
      .feed(challenge.id, last.id)
      .then((page) => {
        setPosts((prev) => [...prev, ...page.posts]);
        setMore(page.more);
        void fetchPhotos(page.posts);
      })
      .catch((e: unknown) => toast(friendlyError(e)))
      .finally(() => setLoadingMore(false));
  };

  const act = (run: () => Promise<unknown>, message: string, close = false) => {
    setOverlay(null);
    run()
      .then(() => {
        toast(message);
        if (close) sheet.requestClose();
        else void refresh();
      })
      .catch((e: unknown) => toast(friendlyError(e)));
  };

  const phase = challengePhase(challenge, today);
  const canPublish = phase === 'andamento' && checkinWindow(challenge, today).includes(today);
  const members = detail?.ranking ?? [];
  const menu: MenuItem[] = challenge.mine
    ? [
        ...(phase !== 'encerrado'
          ? [
              {
                label: 'Convidar amigos',
                icon: UserPlus,
                onSelect: () => setOverlay({ kind: 'convidar' }),
              },
              {
                label: 'Encerrar desafio',
                icon: Flag,
                onSelect: () => setOverlay({ kind: 'encerrar' }),
              },
            ]
          : []),
      ]
    : [{ label: 'Sair do desafio', icon: LogOut, onSelect: () => setOverlay({ kind: 'sair' }) }];

  const overlays = (() => {
    switch (overlay?.kind) {
      case 'publicar':
        return (
          <PostComposer
            challenge={challenge}
            day={today}
            onClose={() => setOverlay(null)}
            onPublished={() => void refresh()}
          />
        );
      case 'convidar':
        return (
          <InviteFriendsDialog
            challenge={challenge}
            exclude={[
              ...members.flatMap((m) => (m.person ? [m.person.id] : [])),
              ...(detail?.invited ?? []).map((p) => p.id),
            ]}
            onClose={() => setOverlay(null)}
            onInvited={() => void refresh()}
          />
        );
      case 'denunciar':
        return <PostReportDialog post={overlay.post} onClose={() => setOverlay(null)} />;
      case 'apagar':
        return (
          <DangerDialog
            title="Apagar registro?"
            confirmLabel="Apagar"
            onClose={() => setOverlay(null)}
            onConfirm={() => act(() => store().deletePost(overlay.post.id), 'Registro apagado')}
          >
            A foto e a legenda somem para todos. O dia continua contando no ranking.
          </DangerDialog>
        );
      case 'sair':
        return (
          <DangerDialog
            title="Sair do desafio?"
            confirmLabel="Sair"
            onClose={() => setOverlay(null)}
            onConfirm={() => act(() => store().leave(challenge.id), 'Você saiu do desafio', true)}
          >
            Você perde a posição, e seus registros e fotos deste desafio são apagados.
          </DangerDialog>
        );
      case 'encerrar':
        return (
          <DangerDialog
            title="Encerrar desafio?"
            confirmLabel="Encerrar"
            onClose={() => setOverlay(null)}
            onConfirm={() => act(() => store().end(challenge.id), 'Desafio encerrado')}
          >
            O ranking fica congelado e ninguém registra mais dias. Convites pendentes são
            cancelados.
          </DangerDialog>
        );
      case 'remover':
        return (
          <DangerDialog
            title={`Remover ${handleOf(overlay.row.person)}?`}
            confirmLabel="Remover"
            onClose={() => setOverlay(null)}
            onConfirm={() =>
              act(
                () => store().remove(challenge.id, overlay.row.person?.id ?? ''),
                'Participante removido',
              )
            }
          >
            A pessoa sai do desafio e os registros e fotos dela são apagados.
          </DangerDialog>
        );
      default:
        return null;
    }
  })();

  const onTabKey = (e: React.KeyboardEvent, index: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = (index + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    goTo(next);
    document.getElementById(tabIds[next] ?? '')?.focus();
  };

  return (
    <ExpandingSheet
      sheet={sheet}
      labelledBy={titleId}
      testId="challenge-screen"
      onDismiss={sheet.requestClose}
      overlays={overlays}
      wide
    >
      <header className="flex h-topbar-compact shrink-0 items-center gap-2 border-b-hair px-sheet-x">
        <Button variant="tile" size="xs" aria-label="Fechar" onClick={sheet.requestClose}>
          <X aria-hidden strokeWidth={1.5} className="size-icon-sm" />
        </Button>
        <h2
          id={titleId}
          className="min-w-0 flex-1 truncate text-center text-title font-semibold tracking-tight"
        >
          {challenge.name}
        </h2>
        {menu.length > 0 ? (
          <Menu
            label="Ações do desafio"
            align="end"
            items={menu}
            trigger={(props) => (
              <button
                type="button"
                {...props}
                aria-label="Ações do desafio"
                className="inline-flex size-touch items-center justify-center rounded-full text-soft hover:text-fg"
              >
                <MoreHorizontal aria-hidden strokeWidth={1.5} className="size-icon" />
              </button>
            )}
          />
        ) : (
          <span className="size-touch" />
        )}
      </header>

      <section
        aria-label="Sobre o desafio"
        className="flex shrink-0 flex-col gap-2 border-b-hair px-sheet-x py-3"
      >
        <div className="flex items-center gap-3">
          <span className="flex shrink-0 -space-x-2" aria-hidden>
            {members.slice(0, 6).map((m) => (
              <ChallengeAvatar
                key={m.person?.id ?? m.position}
                person={m.person}
                size="md"
                className="ring-2 ring-raised"
              />
            ))}
          </span>
          <p className="min-w-0 text-sm text-muted">
            {detail
              ? `${members.length} ${members.length === 1 ? 'participante' : 'participantes'}` +
                (detail.invited.length > 0 ? ` · ${detail.invited.length} convidado(s)` : '')
              : `${challenge.members} participantes`}
          </p>
        </div>
        {challenge.description && (
          <p className="text-md whitespace-pre-line">{challenge.description}</p>
        )}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-soft">
          <span>
            {dayText(challenge.start)} – {dayText(challenge.end)} ·{' '}
            {periodDays(challenge.start, challenge.end)} dias · {periodLine(challenge, today)}
          </span>
          <span className="inline-flex items-center gap-1">
            <Repeat aria-hidden strokeWidth={1.5} className="size-icon-sm" />
            {challenge.habit}
            {challenge.myHabit && challenge.myHabit !== challenge.habit && (
              <span className="text-muted"> (o seu: {challenge.myHabit})</span>
            )}
          </span>
          {challenge.creator && !challenge.mine && (
            <span>Criado por {nameOf(challenge.creator)}</span>
          )}
        </p>
      </section>

      <div
        role="tablist"
        aria-label="Seções do desafio"
        className="relative flex shrink-0 border-b-hair lg:hidden"
      >
        {TABS.map((label, i) => (
          <button
            key={label}
            id={tabIds[i]}
            type="button"
            role="tab"
            aria-selected={active === i}
            aria-controls={panelIds[i]}
            tabIndex={active === i ? 0 : -1}
            onClick={() => goTo(i)}
            onKeyDown={(e) => onTabKey(e, i)}
            className={cn(
              'h-touch flex-1 text-md font-medium transition-colors',
              active === i ? 'text-fg' : 'text-muted hover:text-fg',
            )}
          >
            {label}
          </button>
        ))}
        <span
          aria-hidden
          data-testid="tab-indicator"
          className="absolute bottom-0 left-0 h-tab-indicator w-1/2 bg-accent motion-safe:transition-transform"
          style={{ transform: `translateX(${active * 100}%)` }}
        />
      </div>

      {detailError !== null && !detail ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <TriangleAlert aria-hidden strokeWidth={1.5} className="size-avatar-md text-muted" />
          <p className="text-md text-muted">{friendlyError(detailError)}</p>
          <Button variant="secondary" onClick={() => void refresh()}>
            Tentar de novo
          </Button>
        </div>
      ) : (
        <div
          ref={scrollerRef}
          data-scroll-x
          data-testid="challenge-tabs"
          className="scroll-hidden flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain lg:grid lg:snap-none lg:grid-cols-2 lg:overflow-x-hidden"
        >
          {[0, 1].map((i) => (
            <div
              key={i}
              id={panelIds[i]}
              role="tabpanel"
              aria-labelledby={tabIds[i]}
              aria-label={TABS[i]}
              className={cn(
                'scroll-body min-h-0 w-full shrink-0 snap-start overflow-y-auto overscroll-y-contain px-sheet-x py-4',
                i === 0 && 'lg:border-r-hair',
              )}
            >
              <h3 className="mb-3 hidden text-md font-semibold tracking-tight lg:block">
                {TABS[i]}
              </h3>
              {i === 0 ? (
                detail ? (
                  <RankingPanel
                    rows={detail.ranking}
                    canRemove={challenge.mine && phase !== 'encerrado'}
                    onRemove={(row) => setOverlay({ kind: 'remover', row })}
                  />
                ) : (
                  <ListSkeleton />
                )
              ) : feedLoaded ? (
                <FeedPanel
                  posts={posts}
                  photos={photos}
                  more={more}
                  loadingMore={loadingMore}
                  canPublish={canPublish}
                  onPublish={() => setOverlay({ kind: 'publicar' })}
                  onLoadMore={loadMore}
                  onReport={(post) => setOverlay({ kind: 'denunciar', post })}
                  onDelete={(post) => setOverlay({ kind: 'apagar', post })}
                />
              ) : (
                <ListSkeleton />
              )}
            </div>
          ))}
        </div>
      )}
    </ExpandingSheet>
  );
}

function ListSkeleton() {
  return (
    <LoadingRegion className="flex flex-col gap-2">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-12" />
      ))}
    </LoadingRegion>
  );
}
