import { useEffect, useId, useRef, type ReactNode } from 'react';

import { Button, type ButtonKind } from './Button';

interface SheetProps {
  open: boolean;
  /** Called when the person leaves the sheet: the back key, Escape or a tap outside. */
  onClose: () => void;
  title: string;
  children?: ReactNode;
}

/**
 * A sheet that rises from the bottom edge. It is a modal dialog of the
 * browser, so the focus stays inside it and Escape closes it.
 */
export function BottomSheet({ open, onClose, title, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="rj-sheet"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
    >
      <h2 className="rj-sheet__title" id={titleId}>
        {title}
      </h2>
      {children}
    </dialog>
  );
}

interface ConfirmProps extends Omit<SheetProps, 'children'> {
  /** What the person agrees to, in one or two sentences. */
  body?: ReactNode;
  /** The words of the action, the same words as the button that opened the sheet. */
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  confirmKind?: Extract<ButtonKind, 'primary' | 'danger'>;
  /** The action is running. */
  busy?: boolean;
  confirmDisabled?: boolean;
}

/** A bottom sheet that asks before an action that the person cannot take back. */
export function ConfirmSheet({ body, confirmLabel, cancelLabel = 'Not now', onConfirm, confirmKind = 'primary', busy, confirmDisabled, ...sheet }: ConfirmProps) {
  return (
    <BottomSheet {...sheet}>
      {body && <div className="rj-sheet__body">{body}</div>}
      <div className="rj-sheet__actions">
        <Button kind={confirmKind} block busy={busy} disabled={confirmDisabled} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button kind="quiet" block onClick={sheet.onClose}>
          {cancelLabel}
        </Button>
      </div>
    </BottomSheet>
  );
}
