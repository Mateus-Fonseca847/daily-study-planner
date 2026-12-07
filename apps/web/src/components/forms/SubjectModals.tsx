import { useId, useState, type FormEvent } from 'react';
import { subjectSchema, type Subject } from '@daily/shared';
import { useData } from '../../lib/data/app-store';
import { deleteSubjectWithUndo } from '../../lib/data/actions';
import { subjectLinks, type SubjectDeletion } from '../../lib/data/rules';
import { Button } from '../ui/Button';
import { TextField } from '../ui/Field';
import { DangerDialog } from '../ui/DangerDialog';
import { cn } from '../../lib/cn';
import { Modal } from '../ui/Modal';
import { ColorPicker } from '../ui/ColorPicker';
import { PICKER_COLORS } from '../../lib/palette';

export function SubjectFormModal({
  subject,
  onClose,
}: {
  subject?: Subject | undefined;
  onClose: () => void;
}) {
  const formId = useId();
  const count = useData((s) => s.subjects.length);
  const [name, setName] = useState(subject?.name ?? '');
  const [color, setColor] = useState<string>(
    subject?.color ?? PICKER_COLORS[count % PICKER_COLORS.length] ?? 'ciano',
  );
  const [error, setError] = useState<string | undefined>();

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = subjectSchema.safeParse({ id: subject?.id ?? 'draft', name, color });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Nome inválido.');
      return;
    }
    const store = useData.getState();
    if (subject) store.updateSubject({ ...subject, name: parsed.data.name, color });
    else store.createSubject({ name: parsed.data.name, color });
    onClose();
  };

  return (
    <Modal
      title={subject ? 'Editar matéria' : 'Nova matéria'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form={formId}>
            Salvar
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={onSubmit} className="flex flex-col gap-4 pb-2">
        <TextField
          label="Nome"
          data-autofocus
          value={name}
          error={error}
          onChange={(e) => setName(e.target.value)}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-base font-medium text-soft">Cor</legend>
          <ColorPicker label="Cor da matéria" value={color} onChange={setColor} />
        </fieldset>
      </form>
    </Modal>
  );
}

type Choice = SubjectDeletion['kind'];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Exclusão permanente de matéria. Sem itens ligados, só confirma. Com provas ou tarefas ligadas,
 * oferece duas saídas: a segura (padrão) mantém tudo sem matéria; a outra apaga junto, e só
 * libera o botão depois de marcar a confirmação explícita.
 */
export function SubjectDeleteModal({
  subject,
  onClose,
}: {
  subject: Subject;
  onClose: () => void;
}) {
  const events = useData((s) => s.events);
  const links = subjectLinks({ events }, subject.id);
  const [choice, setChoice] = useState<Choice>('unlink-events');
  const [sure, setSure] = useState(false);
  const items = plural(links.total, 'prova ou tarefa', 'provas e tarefas');
  const what = [
    links.exams > 0 && plural(links.exams, 'prova', 'provas'),
    links.tasks > 0 && plural(links.tasks, 'tarefa', 'tarefas'),
  ]
    .filter(Boolean)
    .join(' e ');
  const deleting = links.total > 0 && choice === 'delete-events';

  const confirm = () => {
    deleteSubjectWithUndo(subject.id, links.total === 0 ? undefined : { kind: choice });
    onClose();
  };

  return (
    <DangerDialog
      title={`Excluir a matéria “${subject.name}”?`}
      confirmLabel="Excluir permanentemente"
      confirmDisabled={deleting && !sure}
      onConfirm={confirm}
      onClose={onClose}
    >
      {links.total === 0 ? (
        <p>Nenhuma prova ou tarefa está ligada a esta matéria.</p>
      ) : (
        <>
          <p>
            Ligadas a esta matéria: <strong className="text-fg">{what}</strong>.
          </p>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">O que fazer com as provas e tarefas</legend>
            {(
              [
                ['unlink-events', 'Manter as provas e tarefas, só removê-las desta matéria'],
                [
                  'delete-events',
                  `Excluir também ${links.total === 1 ? 'a' : 'as'} ${items} desta matéria`,
                ],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-card-sm border-hair p-3 text-fg coarse:min-h-touch',
                  choice === value && 'border-accent-ink',
                )}
              >
                <input
                  type="radio"
                  name="vinculados"
                  checked={choice === value}
                  onChange={() => {
                    setChoice(value);
                    setSure(false);
                  }}
                  className="mt-1 size-checkbox accent-accent-ink"
                />
                {label}
              </label>
            ))}
          </fieldset>
          {deleting && (
            <label className="flex cursor-pointer items-start gap-3 text-fg coarse:min-h-touch">
              <input
                type="checkbox"
                checked={sure}
                onChange={(e) => setSure(e.target.checked)}
                className="mt-1 size-checkbox accent-accent-ink"
              />
              Entendo que {links.total === 1 ? 'ela será apagada' : 'elas serão apagadas'} para
              sempre, com conteúdos e repetições
            </label>
          )}
        </>
      )}
      <p>Dá para desfazer pelo aviso por alguns segundos; depois, não há como recuperar.</p>
    </DangerDialog>
  );
}
