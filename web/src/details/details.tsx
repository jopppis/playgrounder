// The open playground's details: a column beside the map on a wide screen and a sheet below
// it on a phone. The map gives the panel its space and keeps its own content still (see
// src/map/map-view.tsx).

import { X } from 'lucide';
import { useEffect, useRef } from 'preact/hooks';
import { FEATURES, type Playground } from '../data';
import { t } from '../i18n';
import { Icon } from '../icon';
import { playgrounds, selected, selectedId, sidebarCovers } from '../state';
import { mapLinks } from './map-links';
import { VisitSection } from './visit';

/** Shows while a playground is open, also while the playgrounds load. */
export function Details({ failed }: { failed: boolean }) {
  const id = selectedId.value;
  const data = playgrounds.value;

  useEffect(() => {
    if (id === undefined) return;
    const onKey = (event: KeyboardEvent) => {
      // Escape in the confirmation dialog closes only the dialog.
      const inDialog = event.target instanceof Element && event.target.closest('dialog');
      if (event.key === 'Escape' && !event.defaultPrevented && !inDialog) close();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [id]);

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

function PlaygroundDetails({ playground }: { playground: Playground }) {
  const { name, municipality, source, supervised, features = [] } = playground.properties;
  const { coordinates } = playground.geometry;
  // Municipalities have Finnish names in English too.
  const place = playgrounds.value?.municipalities[municipality]?.fi;
  const facts = [
    ...(supervised === undefined ? [] : [t(supervised ? 'supervised.yes' : 'supervised.no')]),
    ...FEATURES.filter((feature) => features.includes(feature)).map((feature) =>
      t(`feature.${feature}`),
    ),
  ];
  return (
    <>
      <Head title={name ?? t('unnamed')} />
      {place && <p class="details-place">{place}</p>}
      {facts.length > 0 && (
        <ul class="details-facts">
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      )}
      <VisitSection playgroundId={playground.id} />
      <ul class="details-links">
        {mapLinks(name, coordinates).map(({ kind, href }) => (
          <li key={kind}>
            {/* A geo: link hands over to an app, so it needs no tab of its own. */}
            <a href={href} {...(kind === 'geo' ? {} : { target: '_blank', rel: 'noreferrer' })}>
              {t(`map.${kind}`)}
            </a>
          </li>
        ))}
      </ul>
      <p class="details-source">{t(`source.${source}`)}</p>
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
      onClick={close}
    >
      <Icon icon={X} size={22} />
    </button>
  );
}

function close() {
  selectedId.value = undefined;
  // Back to the map, where the playground was opened.
  document.querySelector<HTMLElement>('.maplibregl-canvas')?.focus({ preventScroll: true });
}
