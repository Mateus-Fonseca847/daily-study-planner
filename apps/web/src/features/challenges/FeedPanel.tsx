import { useState } from 'react';
import { cn } from '../../lib/cn';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Camera, Flag, ImageOff, MoreHorizontal, Trash2 } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Menu, type MenuItem } from '../../components/ui/Menu';
import type { FeedPost } from '../../lib/challenges/repository';
import { parseDayKey } from '../../lib/dates';
import { ChallengeAvatar, handleOf, nameOf } from './ChallengeAvatar';

interface FeedPanelProps {
  posts: readonly FeedPost[];
  /** caminho → `blob:` das fotos já baixadas. */
  photos: Readonly<Record<string, string>>;
  more: boolean;
  loadingMore: boolean;
  /** Pode publicar o registro de hoje (participante de um desafio em andamento). */
  canPublish: boolean;
  onPublish: () => void;
  onLoadMore: () => void;
  onReport: (post: FeedPost) => void;
  onDelete: (post: FeedPost) => void;
}

const dayLabel = (day: string) => format(parseDayKey(day), "d 'de' MMM", { locale: ptBR });

/** Registros com foto (opcional), nome, data e legenda, do mais novo ao mais antigo. */
export function FeedPanel({
  posts,
  photos,
  more,
  loadingMore,
  canPublish,
  onPublish,
  onLoadMore,
  onReport,
  onDelete,
}: FeedPanelProps) {
  return (
    <div className="flex flex-col gap-3" data-testid="challenge-feed">
      {canPublish && (
        <Button variant="secondary" onClick={onPublish}>
          <Camera aria-hidden strokeWidth={1.5} className="size-icon-sm" />
          Publicar o registro de hoje
        </Button>
      )}
      {posts.length === 0 ? (
        <p className="rounded-card bg-surface p-4 text-center text-md text-muted">
          Nenhum registro publicado ainda. Ao marcar o hábito, você pode publicar uma foto do dia.
        </p>
      ) : (
        <ul aria-label="Registros" className="flex flex-col gap-3">
          {posts.map((post) => (
            <FeedItem
              key={post.id}
              post={post}
              photo={post.photoPath ? photos[post.photoPath] : undefined}
              onReport={onReport}
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
      {more && (
        <Button variant="secondary" disabled={loadingMore} onClick={onLoadMore}>
          {loadingMore ? 'Carregando…' : 'Carregar mais'}
        </Button>
      )}
    </div>
  );
}

function FeedItem({
  post,
  photo,
  onReport,
  onDelete,
}: {
  post: FeedPost;
  photo: string | undefined;
  onReport: (post: FeedPost) => void;
  onDelete: (post: FeedPost) => void;
}) {
  const who = handleOf(post.person);
  const items: MenuItem[] = post.mine
    ? [{ label: 'Apagar registro', icon: Trash2, onSelect: () => onDelete(post) }]
    : [{ label: 'Denunciar', icon: Flag, onSelect: () => onReport(post) }];
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const broken = photo !== undefined && brokenUrl === photo;
  // Até a foto chegar, o lugar já tem o tamanho final e pulsa como skeleton.
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);

  return (
    <li
      aria-label={`Registro de ${nameOf(post.person)} em ${dayLabel(post.day)}`}
      className="flex flex-col gap-2 rounded-card bg-surface p-3"
    >
      <div className="flex items-center gap-2">
        <ChallengeAvatar person={post.person} size="md" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-md font-semibold">{nameOf(post.person)}</span>
          <span className="text-sm text-muted">{dayLabel(post.day)}</span>
        </div>
        <Menu
          label={`Ações do registro de ${who}`}
          align="end"
          items={items}
          trigger={(props) => (
            <button
              type="button"
              {...props}
              aria-label={`Ações do registro de ${who}`}
              className="inline-flex size-touch items-center justify-center rounded-full text-soft hover:text-fg"
            >
              <MoreHorizontal aria-hidden strokeWidth={1.5} className="size-icon" />
            </button>
          )}
        />
      </div>
      {post.photoPath &&
        (photo && !broken ? (
          <img
            src={photo}
            alt={post.caption ? `Foto: ${post.caption}` : `Foto do registro de ${who}`}
            onError={() => setBrokenUrl(photo)}
            onLoad={() => setLoadedUrl(photo)}
            className={cn(
              'aspect-video max-h-feed-photo w-full rounded-md bg-raised object-cover',
              loadedUrl !== photo && 'skeleton',
            )}
          />
        ) : (
          <span className="flex h-24 items-center justify-center gap-2 rounded-md bg-raised text-sm text-muted">
            <ImageOff aria-hidden strokeWidth={1.5} className="size-icon-sm" />
            Foto indisponível
          </span>
        ))}
      {post.caption && <p className="text-md whitespace-pre-line">{post.caption}</p>}
    </li>
  );
}
