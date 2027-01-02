// The user's own data: where it is kept, exporting a backup and importing one.
// The data lives only in this browser, so once enough has changed since the last backup, a
// badge shows on Omat tiedot and on its export button, and a reminder at the top of the
// sidebar until the user closes it. Closed, it stays away until the next backup is due.

import { computed, signal } from '@preact/signals';
import type { TargetedEvent } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { downloadJson } from '../download';
import { t } from '../i18n';
import { Icon } from '../icon';
import { DownloadSimple, Trash, UploadSimple, X } from '../icons';
import { edits, hasData, lastBackupAt, master, masterById, visits } from '../state';
import {
  backupName,
  backupState,
  daysSince,
  type Imported,
  type ImportSummary,
  makeBackup,
  readBackupFile,
  reminderClosed,
  summarizeImport,
} from '../store/backup';
import { isSettled } from '../store/edits';
import { clearLocal, importBackup, saveSetting, setLastBackup, storage } from '../store/local';
import { isVisited, today } from '../store/visits';
import { InstallNote } from './install-hint';

const backup = computed(() =>
  backupState(visits.value.values(), edits.value.values(), lastBackupAt.value, new Date()),
);

/** Whether a backup is due, which a badge on Omat tiedot and its export button shows. */
export const backupDue = computed(() => backup.value.due && storage.value !== 'loading');

/**
 * The time of the last backup when the user closed the reminder, '' before the first one. The
 * reminder stays closed until another backup is made. The app loads it from the settings.
 */
export const backupReminderClosedAt = signal<string | undefined>(undefined);

/** The outcome of the last import, as its string. */
const NOTICES = {
  imported: 'imported',
  invalid: 'importInvalid',
  newer: 'importNewer',
  cleared: 'dataCleared',
} as const;
const notice = signal<keyof typeof NOTICES | undefined>(undefined);

/** At the top of the sidebar, when a backup is due, until the user closes it. */
export function BackupReminder() {
  if (!backupDue.value || reminderClosed(backupReminderClosedAt.value, lastBackupAt.value)) {
    return null;
  }
  return (
    <section class="reminder">
      <div class="reminder-head">
        <p>{t('unsaved')(backup.value.unsaved)}</p>
        <button
          type="button"
          class="icon-button"
          aria-label={t('closeReminder')}
          title={t('closeReminder')}
          onClick={closeReminder}
        >
          <Icon icon={X} size={20} />
        </button>
      </div>
      <button type="button" class="button" onClick={exportBackup}>
        <Icon icon={UploadSimple} size={18} />
        {t('exportBackup')}
      </button>
    </section>
  );
}

function closeReminder() {
  const at = lastBackupAt.peek() ?? '';
  backupReminderClosedAt.value = at;
  void saveSetting('backupReminderClosedAt', at);
}

export function MyDataSection() {
  const last = lastBackupAt.value;
  const { unsaved } = backup.value;
  // Until the visits load, a backup would miss them.
  const loading = storage.value === 'loading';
  const any = hasData.value;
  // The tombstones of discarded edits are stored too, and only deleting the data removes them.
  const stored = any || edits.value.size > 0;
  const shown = notice.value;
  // Deleting gets a section of its own, so that the backup's two buttons share a row.
  const cleared = shown === 'cleared';
  return (
    <div class="my-data">
      <section aria-labelledby="backup-title">
        <h2 id="backup-title">{t('backupTitle')}</h2>
        <p>{t('savedHere')}</p>
        <InstallNote />
        {any && (
          <p>
            {last === undefined ? t('noBackup') : t('lastBackup')(daysSince(last, new Date()))}
            {last !== undefined && unsaved > 0 && ` ${t('unsaved')(unsaved)}`}
          </p>
        )}
        <div class="actions">
          {any && (
            // Short labels under the heading fit side by side. Screen readers hear the full name.
            <button
              type="button"
              class="button"
              aria-label={t('exportBackup')}
              disabled={loading}
              onClick={exportBackup}
            >
              <Icon icon={UploadSimple} size={18} />
              {t('export')}
              {/* The text above says how much isn't in a backup. */}
              {backupDue.value && <span class="badge dot" aria-hidden="true" />}
            </button>
          )}
          <ImportButton disabled={loading} />
        </div>
        {shown && !cleared && (
          <p role={shown === 'invalid' || shown === 'newer' ? 'alert' : 'status'}>
            {t(NOTICES[shown])}
          </p>
        )}
      </section>
      {(stored || cleared) && (
        <section aria-labelledby="delete-title">
          <h2 id="delete-title">{t('deleteSection')}</h2>
          <p>{t('deleteSectionText')}</p>
          {stored && (
            <div class="actions">
              <ClearButton disabled={loading} />
            </div>
          )}
          {cleared && <p role="status">{t('dataCleared')}</p>}
        </section>
      )}
      {storage.value === 'failed' && <p role="alert">{t('storageFailed')}</p>}
    </div>
  );
}

/**
 * Downloads a backup of the visits, removed ones included, and the edits, and records it as
 * the last one.
 */
function exportBackup(): void {
  notice.value = undefined;
  const exportedAt = new Date().toISOString();
  downloadJson(
    makeBackup(visits.peek().values(), edits.peek().values(), exportedAt),
    backupName(today()),
  );
  void setLastBackup(exportedAt);
}

/**
 * Imports a backup. A chosen file is checked and compared with this browser's visits, and a
 * dialog says what importing would change.
 */
function ImportButton({ disabled }: { disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState<{ file: Imported; summary: ImportSummary }>();

  useEffect(() => {
    if (!pending || !dialog.current) return;
    dialog.current.returnValue = '';
    dialog.current.showModal();
  }, [pending]);

  const onFile = async (event: TargetedEvent<HTMLInputElement>) => {
    const chosen = event.currentTarget.files?.[0];
    // So that choosing the same file again is a change too.
    event.currentTarget.value = '';
    if (!chosen) return;
    const read = await readBackupFile(chosen);
    notice.value = typeof read === 'string' ? read : undefined;
    if (typeof read === 'string') return;
    // Edits the published playgrounds have caught up with since the backup would only go again.
    const published = masterById.peek();
    const file = master.peek()
      ? { ...read, edits: read.edits.filter((e) => !isSettled(e, published.get(e.playgroundId))) }
      : read;
    setPending({ file, summary: summarizeImport(visits.peek(), edits.peek(), file) });
  };

  const onClose = async (event: TargetedEvent<HTMLDialogElement>) => {
    const confirmed = event.currentTarget.returnValue === 'import';
    setPending(undefined);
    if (!confirmed || !pending) return;
    // A browser with nothing of its own now holds just what the file does: the file is its
    // backup. Not later than now, or this browser's next changes would count as in the file.
    const restored = !hasData.peek();
    const at = new Date(Math.min(Date.parse(pending.file.exportedAt), Date.now())).toISOString();
    // Before the visits show, so that the reminder doesn't count them while they are stored.
    if (restored) lastBackupAt.value = at;
    await importBackup(pending.file);
    if (storage.peek() === 'failed') return;
    notice.value = 'imported';
    if (restored) void setLastBackup(at);
  };

  return (
    <>
      <button
        type="button"
        class="button"
        aria-label={t('importBackup')}
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <Icon icon={DownloadSimple} size={18} />
        {t('import')}
      </button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => void onFile(event)}
      />
      <dialog
        ref={dialog}
        class="confirm"
        aria-labelledby="import-title"
        onClose={(event) => void onClose(event)}
      >
        <form method="dialog">
          <h2 id="import-title">{t('importTitle')}</h2>
          {pending && <Summary {...pending} />}
          <div class="actions">
            <button type="submit" class="button" value="cancel">
              {t('cancel')}
            </button>
            <button type="submit" class="button primary" value="import">
              {t('import')}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

function Summary({ file, summary }: { file: Imported; summary: ImportSummary }) {
  const changes = [
    summary.added && t('importAdded')(summary.added),
    summary.updated && t('importUpdated')(summary.updated),
    summary.removed && t('importRemoved')(summary.removed),
    summary.edits && t('importEdits')(summary.edits),
  ].filter((change) => typeof change === 'string');
  return (
    <>
      <p>
        {t('backupMade')(today(new Date(file.exportedAt)), file.visits.filter(isVisited).length)}
      </p>
      {changes.length > 0 ? (
        <ul>
          {changes.map((change) => (
            <li key={change}>{change}</li>
          ))}
        </ul>
      ) : (
        <p>{t('importNothing')}</p>
      )}
      {summary.kept > 0 && <p>{t('importKept')(summary.kept)}</p>}
      {summary.stayRemoved > 0 && <p>{t('importStayRemoved')(summary.stayRemoved)}</p>}
    </>
  );
}

/**
 * Deletes the user's data from this browser, after asking. Removed visits go too, so that a
 * backup imported next is taken as it is.
 */
function ClearButton({ disabled }: { disabled: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { unsaved } = backup.value;
  const open = () => {
    if (!dialog.current) return;
    dialog.current.returnValue = '';
    dialog.current.showModal();
  };
  const onClose = async (event: TargetedEvent<HTMLDialogElement>) => {
    if (event.currentTarget.returnValue !== 'clear') return;
    notice.value = undefined;
    await clearLocal();
    if (storage.peek() !== 'failed') notice.value = 'cleared';
  };
  return (
    <>
      <button type="button" class="button" disabled={disabled} onClick={open}>
        <Icon icon={Trash} size={18} />
        {t('clearData')}
      </button>
      <dialog
        ref={dialog}
        class="confirm"
        aria-labelledby="clear-title"
        onClose={(event) => void onClose(event)}
      >
        <form method="dialog">
          <h2 id="clear-title">{t('clearTitle')}</h2>
          <p>{t('clearText')}</p>
          {unsaved > 0 && <p>{t('unsaved')(unsaved)}</p>}
          <div class="actions">
            <button type="submit" class="button" value="cancel">
              {t('cancel')}
            </button>
            <button type="submit" class="button danger" value="clear">
              {t('remove')}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
