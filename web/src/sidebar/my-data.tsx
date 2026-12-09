// The user's own data (plan step 22): where it is kept, exporting a backup and importing one.
// The data lives only in this browser, so a reminder shows at the top of the sidebar once
// enough has changed since the last backup.

import { computed, signal } from '@preact/signals';
import type { TargetedEvent } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { lastBackupAt, visits } from '../state';
import {
  backupName,
  backupState,
  daysSince,
  type Imported,
  type ImportSummary,
  makeBackup,
  readBackupFile,
  summarizeImport,
} from '../store/backup';
import { clearLocal, importVisits, setLastBackup, storage } from '../store/local';
import { isVisited, today } from '../store/visits';

const backup = computed(() => backupState(visits.value.values(), lastBackupAt.value, new Date()));

/** The outcome of the last import, as its string. */
const NOTICES = {
  imported: 'imported',
  invalid: 'importInvalid',
  newer: 'importNewer',
  cleared: 'dataCleared',
} as const;
const notice = signal<keyof typeof NOTICES | undefined>(undefined);

/** At the top of the sidebar, when a backup is due. */
export function BackupReminder() {
  const { unsaved, due } = backup.value;
  if (!due || storage.value === 'loading') return null;
  return (
    <section class="reminder">
      <p>{t('unsaved')(unsaved)}</p>
      <button type="button" class="button" onClick={exportBackup}>
        {t('exportBackup')}
      </button>
    </section>
  );
}

export function MyDataSection() {
  const last = lastBackupAt.value;
  const { unsaved } = backup.value;
  // Until the visits load, a backup would miss them.
  const loading = storage.value === 'loading';
  const any = visits.value.size > 0;
  return (
    <section class="my-data" aria-labelledby="my-data-title">
      <h2 id="my-data-title">{t('myData')}</h2>
      <p>{t('savedHere')}</p>
      {any && (
        <p>
          {last === undefined ? t('noBackup') : t('lastBackup')(daysSince(last, new Date()))}
          {last !== undefined && unsaved > 0 && ` ${t('unsaved')(unsaved)}`}
        </p>
      )}
      <div class="actions">
        {any && (
          <button type="button" class="button" disabled={loading} onClick={exportBackup}>
            {t('exportBackup')}
          </button>
        )}
        <ImportButton disabled={loading} />
        {any && <ClearButton disabled={loading} />}
      </div>
      {notice.value && (
        <p role={notice.value === 'invalid' || notice.value === 'newer' ? 'alert' : 'status'}>
          {t(NOTICES[notice.value])}
        </p>
      )}
      {storage.value === 'failed' && <p role="alert">{t('storageFailed')}</p>}
    </section>
  );
}

/** Downloads a backup of the visits, removed ones included, and records it as the last one. */
function exportBackup(): void {
  notice.value = undefined;
  const exportedAt = new Date().toISOString();
  const file = makeBackup(visits.peek().values(), exportedAt);
  const url = URL.createObjectURL(
    new Blob([`${JSON.stringify(file, null, 2)}\n`], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = backupName(today());
  link.click();
  // Some browsers start reading the file only after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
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
    const file = await readBackupFile(chosen);
    notice.value = typeof file === 'string' ? file : undefined;
    if (typeof file === 'string') return;
    setPending({ file, summary: summarizeImport(visits.peek(), file.visits) });
  };

  const onClose = async (event: TargetedEvent<HTMLDialogElement>) => {
    const confirmed = event.currentTarget.returnValue === 'import';
    setPending(undefined);
    if (!confirmed || !pending) return;
    // A browser with nothing of its own now holds just what the file does: the file is its
    // backup. Not later than now, or this browser's next changes would count as in the file.
    const restored = visits.peek().size === 0;
    const at = new Date(Math.min(Date.parse(pending.file.exportedAt), Date.now())).toISOString();
    // Before the visits show, so that the reminder doesn't count them while they are stored.
    if (restored) lastBackupAt.value = at;
    await importVisits(pending.file.visits);
    if (storage.peek() === 'failed') return;
    notice.value = 'imported';
    if (restored) void setLastBackup(at);
  };

  return (
    <>
      <button
        type="button"
        class="button"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {t('importBackup')}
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
            <button type="submit" class="button primary" value="clear">
              {t('remove')}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
