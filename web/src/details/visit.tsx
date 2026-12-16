// The user's own record of a playground: whether they have been there, on which days, their
// rating and a note.

import type { ComponentChildren, TargetedEvent } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatDate, t } from '../i18n';
import { Icon } from '../icon';
import { CalendarPlus, Check, Star, X } from '../icons';
import { visits } from '../state';
import {
  recordVisit,
  removeVisit,
  removeVisitDay,
  setNote,
  setRating,
  storage,
} from '../store/local';
import { isVisited, NOTE_MAX_LENGTH, removalLoss, today } from '../store/visits';

/** How long the note waits for a pause in typing before it is saved. */
const NOTE_SAVE_MS = 1000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The user's record of a playground. `children` go below the visit button, such as the map app button. */
export function VisitSection({
  playgroundId,
  children,
}: {
  playgroundId: number;
  children?: ComponentChildren;
}) {
  const visit = visits.value.get(playgroundId);
  const visited = isVisited(visit);
  const confirm = useRef<HTMLDialogElement>(null);
  const loss = removalLoss(visit, today());

  const onVisitedClick = () => {
    if (!visited) {
      void recordVisit(playgroundId);
    } else if (loss && confirm.current) {
      // It stays visited unless the user confirms.
      confirm.current.returnValue = '';
      confirm.current.showModal();
    } else {
      void removeVisit(playgroundId);
    }
  };

  return (
    <section class="visit">
      {/* Unvisited, a filled button that marks the visit. Visited, an outlined one with a
          filled disc, pressed, that unmarks it: the two differ by fill and shape. */}
      <div class="visit-actions">
        <button
          type="button"
          class={visited ? 'button visited' : 'button primary visited'}
          aria-pressed={visited}
          onClick={onVisitedClick}
        >
          {visited ? <VisitedMark /> : <Icon icon={Check} size={20} />}
          {visited ? t('visited') : t('markVisited')}
        </button>
        {children}
      </div>
      {visited && visit && <Rating playgroundId={playgroundId} rating={visit.rating} />}
      {storage.value === 'failed' && <p role="alert">{t('storageFailed')}</p>}
      <dialog
        ref={confirm}
        class="confirm"
        aria-labelledby="remove-visit-title"
        onClose={(event) => {
          if (event.currentTarget.returnValue === 'remove') void removeVisit(playgroundId);
        }}
      >
        <form method="dialog">
          <h2 id="remove-visit-title">{t('removeVisitTitle')}</h2>
          {visit && loss && <p>{t('removeVisitText')(visit.dates, loss.rating, loss.note)}</p>}
          <div class="actions">
            <button type="submit" class="button" value="cancel">
              {t('cancel')}
            </button>
            <button type="submit" class="button danger" value="remove">
              {t('remove')}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}

/** The days of a visit and its note, which the panel shows under Kaikki tiedot. */
export function VisitRecord({ playgroundId }: { playgroundId: number }) {
  const visit = visits.value.get(playgroundId);
  if (!isVisited(visit) || !visit) return null;
  return (
    <>
      <VisitDates playgroundId={playgroundId} dates={visit.dates} />
      <Note playgroundId={playgroundId} note={visit.note ?? ''} />
    </>
  );
}

/** A check in a filled disc. */
function VisitedMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" class="visited-disc" />
      <path
        d="M17 8 10.1 14.9 7 11.8"
        fill="none"
        stroke="#ffffff"
        stroke-width="2.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

function Rating({ playgroundId, rating }: { playgroundId: number; rating?: number }) {
  return (
    <fieldset class="rating">
      <legend>{t('rating')}</legend>
      <div class="stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} class="star">
            <input
              type="radio"
              name="rating"
              value={n}
              checked={rating === n}
              aria-label={t('stars')(n)}
              onChange={() => void setRating(playgroundId, n)}
            />
            {/* Filled up to the rating, so it shows without colour. */}
            <Icon icon={Star} size={28} fill={rating !== undefined && n <= rating} />
          </label>
        ))}
      </div>
      {rating !== undefined && (
        <button
          type="button"
          class="link-button"
          onClick={() => void setRating(playgroundId, undefined)}
        >
          {t('removeRating')}
        </button>
      )}
    </fieldset>
  );
}

/**
 * The visit's days, and a button that adds one. The button first opens a date field, set to
 * today, and the day is added once the user confirms it. Escape or Peruuta closes the field.
 */
function VisitDates({ playgroundId, dates }: { playgroundId: number; dates: string[] }) {
  const [adding, setAdding] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  // Set when the field closes, so that the focus returns to the button that opened it.
  const refocus = useRef(false);
  const latest = today();

  useEffect(() => {
    if (adding) field.current?.focus();
    else if (refocus.current) addButton.current?.focus();
    refocus.current = false;
  }, [adding]);

  const close = () => {
    refocus.current = true;
    setAdding(false);
  };
  const onSubmit = (event: TargetedEvent<HTMLFormElement>) => {
    event.preventDefault();
    const day = new FormData(event.currentTarget).get('day');
    if (typeof day === 'string' && DAY.test(day) && day <= today()) {
      void recordVisit(playgroundId, day);
      close();
    }
  };
  return (
    <section class="visit-dates" aria-labelledby="visit-dates-title">
      <h3 id="visit-dates-title">{t('visitDates')}</h3>
      <ul>
        {/* Newest first. */}
        {[...dates].reverse().map((day) => (
          <li key={day}>
            {formatDate(day)}
            {/* The last day goes with the visit, through the visit button. */}
            {dates.length > 1 && (
              <button
                type="button"
                class="icon-button"
                aria-label={t('removeDate')(day)}
                title={t('removeDate')(day)}
                onClick={() => void removeVisitDay(playgroundId, day)}
              >
                <Icon icon={X} size={18} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {adding ? (
        <form
          class="add-visit"
          onSubmit={onSubmit}
          onKeyDown={(event) => {
            // Closes the field, not the playground.
            if (event.key !== 'Escape') return;
            event.preventDefault();
            close();
          }}
        >
          <input
            ref={field}
            type="date"
            name="day"
            aria-label={t('visitDate')}
            defaultValue={latest}
            max={latest}
            required
          />
          <button type="submit" class="button primary">
            {t('add')}
          </button>
          <button type="button" class="button" onClick={close}>
            {t('cancel')}
          </button>
        </form>
      ) : (
        <button
          ref={addButton}
          type="button"
          class="button add-visit-open"
          onClick={() => setAdding(true)}
        >
          <Icon icon={CalendarPlus} size={18} />
          {t('addVisit')}
        </button>
      )}
    </section>
  );
}

/**
 * The note is saved after a pause in typing, when the field loses focus, when the page is
 * hidden and when the panel closes. Only what the user typed is saved, so a note changed in
 * another tab meanwhile isn't overwritten by an untouched field.
 */
function Note({ playgroundId, note }: { playgroundId: number; note: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(note);
  // What the user typed and hasn't been saved, if anything.
  const unsaved = useRef<string | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Saves what the user typed. False when there was nothing to save. */
  const save = (): boolean => {
    clearTimeout(timer.current);
    if (unsaved.current === undefined) return false;
    void setNote(playgroundId, unsaved.current);
    unsaved.current = undefined;
    return true;
  };

  // The saved note shows unless the user is writing.
  useEffect(() => {
    if (unsaved.current === undefined && document.activeElement !== field.current) setDraft(note);
  }, [note]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') save();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      save();
    };
    // save reads only refs and the playground, which a new panel gets with its key.
  }, []);

  return (
    <label class="note">
      {t('note')}
      <textarea
        ref={field}
        rows={3}
        maxLength={NOTE_MAX_LENGTH}
        value={draft}
        onInput={(event) => {
          const value = event.currentTarget.value;
          setDraft(value);
          unsaved.current = value;
          clearTimeout(timer.current);
          timer.current = setTimeout(save, NOTE_SAVE_MS);
        }}
        onBlur={() => {
          // Once saved, the new note arrives as a prop. Otherwise show the saved one, which
          // may have changed in another tab while the field had focus.
          if (!save()) setDraft(note);
        }}
      />
    </label>
  );
}
