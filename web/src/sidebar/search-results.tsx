import { computed, signal } from '@preact/signals';
import { useMemo } from 'preact/hooks';
import type { PlaygroundData } from '../data';
import { t } from '../i18n';
import { filters, goTo, type MapTarget, mapView, playgrounds, visitedIds } from '../state';
import { setFilters } from './filter-section';
import { withSearchedMunicipality } from './filters';
import { buildIndex, search } from './search';

/** How many playgrounds the results list at most. */
const LIMIT = 50;

/** What the user typed in the search field. */
export const query = signal('');

const index = computed(() => {
  const data = playgrounds.value;
  return data && buildIndex(data);
});

/** Nearest to the map's centre first, as it was when the query changed. */
const results = computed(() => {
  const searchIndex = index.value;
  const view = mapView.peek();
  if (!searchIndex) return undefined;
  return search(searchIndex, query.value, view ? [view.lon, view.lat] : [25, 64], LIMIT);
});

/**
 * Goes to a result. A municipality filter moves to a chosen municipality, so that its
 * playgrounds show.
 */
export function chooseResult(target: MapTarget): void {
  if ('municipality' in target) {
    const next = withSearchedMunicipality(filters.peek(), target.municipality);
    if (next !== filters.peek()) setFilters(next);
  }
  goTo(target);
}

/** The first result: a municipality, or else a playground. */
export function firstResult(): MapTarget | undefined {
  const found = results.value;
  const code = found?.municipalities[0];
  if (code !== undefined) return { municipality: code };
  const playground = found?.playgrounds[0];
  return playground && { playground: playground.id };
}

export function SearchResults({ data }: { data: PlaygroundData }) {
  const found = results.value;
  const visited = visitedIds.value;
  const counts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of data.features) {
      const code = p.properties.municipality;
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    return counts;
  }, [data]);
  if (!found) return null;

  const more = found.total > found.playgrounds.length;
  return (
    <section class="results" aria-label={t('search')}>
      <p role="status">
        {t('matches')(found.total)}
        {more && `. ${t('firstMatches')(found.playgrounds.length)}`}
      </p>
      <ul>
        {found.municipalities.map((code) => {
          const municipality = data.municipalities[code];
          return (
            municipality && (
              <li key={`m${code}`}>
                <button
                  type="button"
                  class="result"
                  onClick={() => chooseResult({ municipality: code })}
                >
                  <span class="result-name">{municipality.fi}</span>
                  <span class="result-meta">{t('municipalityMatch')(counts.get(code) ?? 0)}</span>
                </button>
              </li>
            )
          );
        })}
        {found.playgrounds.map((playground) => {
          const { name, municipality } = playground.properties;
          const meta = [data.municipalities[municipality]?.fi];
          if (visited.has(playground.id)) meta.push(t('visited'));
          return (
            <li key={playground.id}>
              <button
                type="button"
                class="result"
                onClick={() => chooseResult({ playground: playground.id })}
              >
                <span class="result-name">{name ?? t('unnamed')}</span>
                <span class="result-meta">{meta.filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
