// The user's changes to the playgrounds (plan step 23): adding a playground, the list of
// changes, each of which can be discarded, and exporting them as a changes file. The user
// attaches the file to a new GitHub issue, and the maintainer merges it with
// `pg apply-changes`.

import { Download, ExternalLink, MapPinPlus, X } from 'lucide';
import { useRef, useState } from 'preact/hooks';
import { ConfirmDialog, openDialog } from '../confirm';
import { downloadJson } from '../download';
import { t } from '../i18n';
import { Icon } from '../icon';
import { edits, goTo, masterById, playgroundsById, selectedId, startAdding } from '../state';
import {
  changedFields,
  changesName,
  type Edit,
  makeChanges,
  newIssueUrl,
  pendingEdits,
} from '../store/edits';
import { discardEdits } from '../store/local';
import { today } from '../store/visits';

export function EditsSection() {
  const published = masterById.value;
  const list = pendingEdits(edits.value.values(), published);
  const dialog = useRef<HTMLDialogElement>(null);
  const [discarding, setDiscarding] = useState<Edit>();

  const discard = (edit: Edit) => {
    // An added playground that was open is gone.
    if (edit.op === 'add' && selectedId.peek() === edit.playgroundId) {
      selectedId.value = undefined;
    }
    void discardEdits([edit.playgroundId]);
  };

  return (
    <div class="edits">
      <p>{t('editsText')}</p>
      <div class="actions">
        <button type="button" class="button" onClick={startAdding}>
          <Icon icon={MapPinPlus} size={18} />
          {t('addPlayground')}
        </button>
      </div>
      {list.length > 0 && (
        <ul class="edit-list">
          {list.map((edit) => {
            const id = edit.playgroundId;
            const name =
              (playgroundsById.value.get(id) ?? published.get(id))?.properties.name ?? t('unnamed');
            const content = (
              <>
                {name}
                <span class="result-meta">{describe(edit)}</span>
              </>
            );
            return (
              <li key={id}>
                {/* A deleted playground isn't on the map to go to. */}
                {edit.op === 'delete' ? (
                  <p class="result">{content}</p>
                ) : (
                  <button type="button" class="result" onClick={() => goTo({ playground: id })}>
                    {content}
                  </button>
                )}
                <button
                  type="button"
                  class="icon-button"
                  aria-label={t('discardEdit')(name)}
                  title={t('discardEdit')(name)}
                  onClick={() => {
                    setDiscarding(edit);
                    openDialog(dialog.current);
                  }}
                >
                  <Icon icon={X} size={18} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {list.length > 0 && (
        <>
          <p>{t('sendChanges')}</p>
          <div class="actions">
            <button type="button" class="button" onClick={exportChanges}>
              <Icon icon={Download} size={18} />
              {t('exportChanges')}
            </button>
          </div>
          <p class="external-link">
            <a
              href={newIssueUrl(t('issueTitle'), t('issueBody')(changesName(today())))}
              target="_blank"
              rel="noreferrer"
            >
              {t('newIssue')}
              <Icon icon={ExternalLink} size={16} />
            </a>
          </p>
        </>
      )}
      <ConfirmDialog
        dialog={dialog}
        title={t('discardTitle')}
        action={t('discard')}
        onConfirm={() => discarding && discard(discarding)}
      >
        <p>{t(discarding?.op === 'add' ? 'discardAddText' : 'discardText')}</p>
      </ConfirmDialog>
    </div>
  );
}

/** Lisätty, Poistettu, or Muutettu: sijainti ja nimi */
function describe(edit: Edit): string {
  if (edit.op === 'add') return t('change.add');
  if (edit.op === 'delete') return t('change.delete');
  return t('change.update')(changedFields(edit).map((field) => t(`field.${field}`)));
}

/** Downloads the changes file of the pending edits. */
function exportChanges(): void {
  const file = makeChanges(edits.peek().values(), masterById.peek(), new Date().toISOString());
  downloadJson(file, changesName(today()), 'application/geo+json');
}
