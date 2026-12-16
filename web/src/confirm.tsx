// A native dialog that asks before something is lost.

import type { ComponentChildren, RefObject } from 'preact';
import { useId } from 'preact/hooks';
import { t } from './i18n';

/** Opens a dialog with nothing chosen yet. */
export function openDialog(dialog: HTMLDialogElement | null): void {
  if (!dialog) return;
  dialog.returnValue = '';
  dialog.showModal();
}

/**
 * Asks with a title and text. onConfirm runs when the user chooses the action, which loses
 * something, so its button is red. onCancel runs when they don't: Peruuta, or Escape.
 */
export function ConfirmDialog({
  dialog,
  title,
  action,
  onConfirm,
  onCancel,
  children,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  title: string;
  action: string;
  onConfirm: () => void;
  onCancel?: () => void;
  children: ComponentChildren;
}) {
  const id = useId();
  return (
    <dialog
      ref={dialog}
      class="confirm"
      aria-labelledby={id}
      onClose={(event) => {
        if (event.currentTarget.returnValue === 'confirm') onConfirm();
        else onCancel?.();
      }}
    >
      <form method="dialog">
        <h2 id={id}>{title}</h2>
        {children}
        <div class="actions">
          <button type="submit" class="button" value="cancel">
            {t('cancel')}
          </button>
          <button type="submit" class="button danger" value="confirm">
            {action}
          </button>
        </div>
      </form>
    </dialog>
  );
}
