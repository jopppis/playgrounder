// The open playground's details, in the panel on a wide screen (src/sidebar/panel.tsx) and in
// the sheet on a phone (src/sheet/phone.tsx).

import { signal } from '@preact/signals';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import type { Playground, ReviewLink } from '../data';
import { askToDiscard } from '../discard';
import { siteName, t } from '../i18n';
import { Icon } from '../icon';
import { CaretDown, X } from '../icons';
import { OutLink } from '../sidebar/about';
import {
  closeDetails,
  editingPlayground,
  placing,
  playgrounds,
  selected,
  selectedId,
} from '../state';
import type { Fields } from '../store/edits';
import { addPlayground } from '../store/local';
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
      askToDiscard(() => {
        if (placing.peek() === 'move') placing.value = undefined;
        else closeDetails();
      });
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [id, adding]);

  if (adding && data) {
    return (
      <aside class="details panel" aria-label={t('details')}>
        <AddPlayground />
      </aside>
    );
  }
  if (id === undefined || (failed && !data)) return null;
  const playground = selected.value;
  return (
    <aside class="details panel" aria-label={t('details')}>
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
  // For the search field, which asks before it closes the form.
  useEffect(() => {
    editingPlayground.value = editing;
    return () => {
      editingPlayground.value = false;
    };
  }, [editing]);
  const { name, municipality, source, supervised } = playground.properties;
  const title = name ?? t('unnamed');
  const unnamed = name === undefined;
  if (placing.value === 'move') {
    return (
      <>
        <Head key="move" title={title} unnamed={unnamed} />
        <MovePlayground playground={playground} />
      </>
    );
  }
  if (editing) {
    return (
      <>
        <Head key="edit" title={title} unnamed={unnamed} />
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
      <Head key="view" title={title} unnamed={unnamed} />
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
      <Reviews links={playground.properties.reviews ?? []} />
      <details
        class="more"
        open={moreOpen.value}
        onToggle={(event) => {
          moreOpen.value = event.currentTarget.open;
        }}
      >
        <summary>
          {t('allDetails')}
          <Icon icon={CaretDown} size={20} />
        </summary>
        <VisitRecord playgroundId={playground.id} />
        <p class="details-source">{t(`source.${source}`)}</p>
        <EditActions playground={playground} onEdit={() => setEditing(true)} />
      </details>
    </>
  );
}

/**
 * Links to reviews of the playground on other sites, each named after its site. The reviews
 * and their ratings are the sites' own, so only the links show.
 */
function Reviews({ links }: { links: readonly ReviewLink[] }) {
  // The data comes from pg build, which checks the links, but only a web address may open.
  const shown = links.filter((link) => link.url.startsWith('https://'));
  const headingId = useId();
  if (shown.length === 0) return null;
  return (
    <section class="details-reviews" aria-labelledby={headingId}>
      <h3 id={headingId}>{t('reviews')}</h3>
      <ul>
        {shown.map((link) => (
          <li key={link.url} class="external-link">
            <OutLink href={link.url}>{siteName(link.site, link.url)}</OutLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Whether Kaikki tiedot is open: the visit's days and note, the source and edit mode, below the
 * visit, the map app and the rating. Closed at start, it stays as the user left it for the next
 * playground.
 */
const moreOpen = signal(false);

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
/** The panel's heading. An unnamed playground's placeholder title is muted, unlike a name. */
function Head({ title, unnamed = false }: { title: string; unnamed?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <div class="panel-head">
      <h2 ref={heading} tabIndex={-1} class={unnamed ? 'unnamed' : undefined}>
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
      onClick={() => askToDiscard(closeDetails)}
    >
      <Icon icon={X} size={22} />
    </button>
  );
}
