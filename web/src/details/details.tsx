// The open playground's details: a column beside the map on a wide screen and a sheet below
// it on a phone. The map gives the panel its space and keeps its own content still (see
// src/map/map-view.tsx).

import { signal } from '@preact/signals';
import { ChevronDown, X } from 'lucide';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Playground } from '../data';
import { t } from '../i18n';
import { Icon } from '../icon';
import {
  closeDetails,
  placing,
  playgrounds,
  selected,
  selectedId,
  sidebarCovers,
  visits,
} from '../state';
import type { Fields } from '../store/edits';
import { addPlayground } from '../store/local';
import { isVisited } from '../store/visits';
import { AddPlaygroundForm, EditActions, EditPlayground, MovePlayground } from './edit';
import { MapAppButton } from './map-app-button';
import { VisitRecord, VisitSection } from './visit';

/** Shows while a playground is open, also while the playgrounds load, or while adding one. */
export function Details({ failed }: { failed: boolean }) {
  const id = selectedId.value;
  const data = playgrounds.value;
  const adding = placing.value === 'add';

  useEffect(() => {
    if (id === undefined && !adding) return;
    const onKey = (event: KeyboardEvent) => {
      // Escape in a dialog closes only the dialog.
      const inDialog = event.target instanceof Element && event.target.closest('dialog');
      if (event.key !== 'Escape' || event.defaultPrevented || inDialog) return;
      // While moving the playground, it goes back to its details.
      if (placing.peek() === 'move') placing.value = undefined;
      else closeDetails();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [id, adding]);

  if (adding && data) {
    return (
      <aside class="details panel" aria-label={t('details')} inert={sidebarCovers.value}>
        <AddPlayground />
      </aside>
    );
  }
  if (id === undefined || (failed && !data)) return null;
  const playground = selected.value;
  return (
    <aside class="details panel" aria-label={t('details')} inert={sidebarCovers.value}>
      {!data ? (
        <div class="panel-head">
          <p role="status">{t('loading')}</p>
          <CloseButton />
        </div>
      ) : playground ? (
        <PlaygroundDetails key={id} playground={playground} />
      ) : (
        <div key={id}>
          <Head title={t('notFound')} />
          <p>{t('notFoundText')}</p>
        </div>
      )}
    </aside>
  );
}

/**
 * A playground's details, or the form that changes them, or the step that moves it. The heading
 * takes the focus again as each opens.
 */
function PlaygroundDetails({ playground }: { playground: Playground }) {
  const [editing, setEditing] = useState(false);
  const { name, municipality, supervised } = playground.properties;
  const title = name ?? t('unnamed');
  if (placing.value === 'move') {
    return (
      <>
        <Head key="move" title={title} />
        <MovePlayground playground={playground} />
      </>
    );
  }
  if (editing) {
    return (
      <>
        <Head key="edit" title={title} />
        <EditPlayground playground={playground} onDone={() => setEditing(false)} />
      </>
    );
  }
  const { coordinates } = playground.geometry;
  // Municipalities have Finnish names in English too.
  const place = playgrounds.value?.municipalities[municipality]?.fi;
  const facts =
    supervised === undefined ? [] : [t(supervised ? 'supervised.yes' : 'supervised.no')];
  return (
    <>
      <Head key="view" title={title} />
      {place && <p class="details-place">{place}</p>}
      {facts.length > 0 && (
        <ul class="details-facts">
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      )}
      <VisitSection playgroundId={playground.id}>
        <MapAppButton name={name} point={coordinates} />
      </VisitSection>
      {isVisited(visits.value.get(playground.id)) ? (
        <details
          class="more"
          open={moreOpen.value}
          onToggle={(event) => {
            moreOpen.value = event.currentTarget.open;
          }}
        >
          <summary>
            {t('allDetails')}
            <Icon icon={ChevronDown} size={20} />
          </summary>
          <More playground={playground} onEdit={() => setEditing(true)} />
        </details>
      ) : (
        <More playground={playground} onEdit={() => setEditing(true)} />
      )}
    </>
  );
}

/**
 * Whether Kaikki tiedot is open. Closed at start, it stays as the user left it for the next
 * playground.
 */
const moreOpen = signal(false);

/**
 * What a visited playground keeps under Kaikki tiedot: the visit's days and note, the source
 * and edit mode. The visit, the map app and the rating stay above it. An unvisited playground
 * shows the source and edit mode as they are.
 */
function More({ playground, onEdit }: { playground: Playground; onEdit: () => void }) {
  return (
    <>
      <VisitRecord playgroundId={playground.id} />
      <p class="details-source">{t(`source.${playground.properties.source}`)}</p>
      <EditActions playground={playground} onEdit={onEdit} />
    </>
  );
}

/** A new playground: where it is and what it has. Once added, its details open. */
function AddPlayground() {
  const add = (fields: Fields) => {
    const id = addPlayground(fields);
    placing.value = undefined;
    selectedId.value = id;
  };
  return (
    <>
      <Head title={t('addTitle')} />
      <AddPlaygroundForm onAdd={add} />
    </>
  );
}

/**
 * The panel's heading and close button. The heading takes the focus when the panel opens or
 * shows another playground, so keyboard and screen reader users land on it.
 */
function Head({ title }: { title: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <div class="panel-head">
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      <CloseButton />
    </div>
  );
}

function CloseButton() {
  return (
    <button
      type="button"
      class="icon-button"
      aria-label={t('close')}
      title={t('close')}
      onClick={closeDetails}
    >
      <Icon icon={X} size={22} />
    </button>
  );
}
