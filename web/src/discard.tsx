// Asks before something closes a form whose changes it would lose: a playground being added,
// moved or edited. The form's own Peruuta closes it without asking.

import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { ConfirmDialog, openDialog } from './confirm';
import { t } from './i18n';
import { formOpen } from './state';

interface Asking {
  proceed: () => void;
  cancel?: () => void;
}

const asking = signal<Asking | undefined>(undefined);

/**
 * Runs `proceed` at once while no form is open. Otherwise it asks first, and runs `proceed`
 * once the user discards the form, or `cancel` if they keep it.
 */
export function askToDiscard(proceed: () => void, cancel?: () => void): void {
  if (!formOpen()) proceed();
  else asking.value = { proceed, cancel };
}

/** The question, once in the app. */
export function DiscardDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  // Where the focus was, which it returns to.
  const opener = useRef<HTMLElement | null>(null);
  const current = asking.value;

  useEffect(() => {
    if (!current || dialog.current?.open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    openDialog(dialog.current);
  }, [current]);

  // The dialog gives the focus back as it closes, but Chromium drops what the user types next
  // into a field that had it, until the field is focused again.
  const refocus = () => {
    const el = opener.current;
    if (el && document.activeElement === el) {
      el.blur();
      el.focus();
    }
  };

  return (
    <ConfirmDialog
      dialog={dialog}
      title={t('discardTitle')}
      action={t('discard')}
      onConfirm={() => {
        asking.value = undefined;
        current?.proceed();
        refocus();
      }}
      onCancel={() => {
        asking.value = undefined;
        current?.cancel?.();
        refocus();
      }}
    >
      <p>{t('formDiscardText')}</p>
    </ConfirmDialog>
  );
}
