import type { ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';

interface DangerDialogProps {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  /** Desabilita a confirmação (ex.: falta marcar “Entendo que…”). */
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * Confirmação curta de uma exclusão: o que some e se dá para recuperar. “Cancelar” recebe o foco
 * (Enter não apaga sem querer); a confirmação usa o estilo de perigo.
 */
export function DangerDialog({
  title,
  children,
  confirmLabel,
  confirmDisabled,
  onConfirm,
  onClose,
}: DangerDialogProps) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" data-autofocus onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" disabled={confirmDisabled} onClick={onConfirm}>
            <Trash2 aria-hidden strokeWidth={1.5} className="size-icon-sm" />
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 pb-2 text-md text-soft">{children}</div>
    </Modal>
  );
}
