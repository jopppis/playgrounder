// Changing a playground: its name and supervised state, its place on the map,
// or deleting it. The changes show only in this browser until the user exports them
// from the sidebar (src/sidebar/edits-section.tsx).
//
// To place a playground, the user moves the map under a pin at its centre (src/app.tsx), by
// dragging it, tapping it or with the keyboard.

import { signal } from '@preact/signals';
import type { TargetedEvent } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { ConfirmDialog, openDialog } from '../confirm';
import type { Playground } from '../data';
import { askToDiscard } from '../discard';
import { t } from '../i18n';
import { Icon } from '../icon';
import { ArrowsOutCardinal, PencilSimple } from '../icons';
import { PLAYGROUND_ZOOM } from '../map/playgrounds';
import { closeDetails, edits, focusMap, mapView, masterById, placing } from '../state';
import { cleanName, type Fields, fieldsOf, isSettled, NAME_MAX_LENGTH } from '../store/edits';
import { changePlayground, deletePlayground, discardEdits } from '../store/local';

/** What the form sets: everything but the place. */
export type Info = Omit<Fields, 'coordinates'>;

const SUPERVISED = [true, false, undefined] as const;

/** Whether the map is close enough in to place a playground by its centre. */
function closeEnough(): boolean {
  return (mapView.value?.zoom ?? 0) >= PLAYGROUND_ZOOM;
}

/** The map's centre, where the pin is. */
function pinned(): [number, number] | undefined {
  const view = mapView.peek();
  return view && [view.lon, view.lat];
}

/**
 * Whether the details show the buttons that change a playground. It starts off, so the details
 * stay short for the many who only look, and stays as the user left it until a reload.
 */
const editMode = signal(false);

/**
 * Below a playground's details: whether the user has changed it, and the edit mode switch with
 * the buttons to change it.
 */
export function EditActions({
  playground,
  onEdit,
}: {
  playground: Playground;
  onEdit: () => void;
}) {
  const published = masterById.value.get(playground.id);
  const edit = edits.value.get(playground.id);
  const changed = edit !== undefined && !isSettled(edit, published);
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <div class="edit-actions">
      {!published && <p>{t('addedHere')}</p>}
      {published && changed && (
        <div>
          <p>{t('changedHere')}</p>
          <button type="button" class="link-button" onClick={() => openDialog(dialog.current)}>
            {t('discardChanges')}
          </button>
          <ConfirmDialog
            dialog={dialog}
            title={t('discardTitle')}
            action={t('discard')}
            onConfirm={() => void discardEdits([playground.id])}
          >
            <p>{t('discardText')}</p>
          </ConfirmDialog>
        </div>
      )}
      <label class="check">
        <input
          type="checkbox"
          checked={editMode.value}
          onChange={(event) => {
            editMode.value = event.currentTarget.checked;
          }}
        />
        {t('editMode')}
      </label>
      {editMode.value && (
        <div class="actions">
          <button type="button" class="button" onClick={onEdit}>
            <Icon icon={PencilSimple} size={18} />
            {t('edit')}
          </button>
          <button
            type="button"
            class="button"
            onClick={() => {
              placing.value = 'move';
            }}
          >
            <Icon icon={ArrowsOutCardinal} size={18} />
            {t('move')}
          </button>
        </div>
      )}
    </div>
  );
}

/** The form for a playground's name and supervised state, and deleting it. */
export function EditPlayground({
  playground,
  onDone,
}: {
  playground: Playground;
  onDone: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const save = (info: Info) => {
    void changePlayground(playground.id, { ...info, coordinates: playground.geometry.coordinates });
    onDone();
  };
  return (
    <div class="edit">
      <PlaygroundForm
        initial={fieldsOf(playground)}
        action={t('save')}
        onSubmit={save}
        onCancel={onDone}
      />
      <button type="button" class="link-button" onClick={() => openDialog(dialog.current)}>
        {t('deletePlayground')}
      </button>
      <ConfirmDialog
        dialog={dialog}
        title={t('deleteTitle')}
        action={t('remove')}
        onConfirm={() => {
          void deletePlayground(playground.id);
          closeDetails();
        }}
      >
        <p>{t('deleteText')}</p>
      </ConfirmDialog>
    </div>
  );
}

/** Moving the open playground: the user moves the map under the pin, then saves. */
export function MovePlayground({ playground }: { playground: Playground }) {
  // The next step is on the map, also with the keyboard.
  useEffect(() => focusMap(), []);
  const save = () => {
    const coordinates = pinned();
    placing.value = undefined;
    if (coordinates) void changePlayground(playground.id, { ...fieldsOf(playground), coordinates });
  };
  return (
    <div class="edit">
      <PlaceHint />
      <div class="actions">
        <button
          type="button"
          class="button"
          onClick={() => {
            placing.value = undefined;
          }}
        >
          {t('cancel')}
        </button>
        <button type="button" class="button primary" disabled={!closeEnough()} onClick={save}>
          {t('saveLocation')}
        </button>
      </div>
    </div>
  );
}

/** Adding a playground: the user moves the map under the pin and fills in the form. */
export function AddPlaygroundForm({ onAdd }: { onAdd: (fields: Fields) => void }) {
  return (
    <div class="edit">
      <PlaceHint />
      <PlaygroundForm
        initial={{}}
        action={t('add')}
        disabled={!closeEnough()}
        onSubmit={(info) => {
          const coordinates = pinned();
          if (coordinates) onAdd({ ...info, coordinates });
        }}
        onCancel={closeDetails}
      />
    </div>
  );
}

function PlaceHint() {
  return (
    <div>
      <p>{t('placeHint')}</p>
      {!closeEnough() && <p role="status">{t('zoomIn')}</p>}
    </div>
  );
}

/** The name and the supervised state. Escape cancels. */
function PlaygroundForm({
  initial,
  action,
  disabled = false,
  onSubmit,
  onCancel,
}: {
  initial: Info;
  action: string;
  disabled?: boolean;
  onSubmit: (info: Info) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial.name ?? '');
  const [supervised, setSupervised] = useState(initial.supervised);

  const submit = (event: TargetedEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    const cleaned = cleanName(name);
    onSubmit({
      ...(cleaned !== undefined && { name: cleaned }),
      ...(supervised !== undefined && { supervised }),
    });
  };
  // Escape cancels wherever the focus is, such as on the heading, but closes only a dialog in
  // one. This listener runs before the panel's, which would close the panel.
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : undefined;
      if (event.key !== 'Escape' || target?.closest('dialog, .sidebar')) return;
      event.preventDefault();
      askToDiscard(() => cancel.current());
    };
    addEventListener('keydown', onKey, { capture: true });
    return () => removeEventListener('keydown', onKey, { capture: true });
  }, []);

  return (
    <form class="playground-form" onSubmit={submit}>
      <div class="field">
        <label for="playground-name">{t('name')}</label>
        <input
          id="playground-name"
          type="text"
          value={name}
          maxLength={NAME_MAX_LENGTH}
          autocomplete="off"
          aria-describedby="playground-name-hint"
          onInput={(event) => setName(event.currentTarget.value)}
        />
        <p id="playground-name-hint" class="hint">
          {t('nameHint')}
        </p>
      </div>
      <fieldset class="options">
        <legend>{t('supervisedTitle')}</legend>
        {SUPERVISED.map((value) => (
          <label key={String(value)} class="check">
            <input
              type="radio"
              name="supervised"
              checked={supervised === value}
              onChange={() => setSupervised(value)}
            />
            {t(value === undefined ? 'unknown' : value ? 'yes' : 'no')}
          </label>
        ))}
      </fieldset>
      <div class="actions">
        <button type="button" class="button" onClick={onCancel}>
          {t('cancel')}
        </button>
        <button type="submit" class="button primary" disabled={disabled}>
          {action}
        </button>
      </div>
    </form>
  );
}
