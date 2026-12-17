import { computed, signal } from '@preact/signals';
import type { Playground, PlaygroundData } from '../data';
import { t } from '../i18n';
import { Icon } from '../icon';
import { Star } from '../icons';
import { counted, filters, goTo, type MapTarget, mapCentre, playgrounds, visits } from '../state';
import { isVisited } from '../store/visits';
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

/**
 * How many playgrounds each municipality has, by code, as the counts count them: without the
 * unnamed ones that the filters leave out by default. The search still finds those.
 */
const municipalityCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const p of counted.value) {
    const code = p.properties.municipality;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return counts;
});

/** Nearest to the map's centre first, as it was when the query changed. */
const results = computed(() => {
  const searchIndex = index.value;
  if (!searchIndex) return undefined;
  return search(searchIndex, query.value, mapCentre.peek(), LIMIT);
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
  const counts = municipalityCounts.value;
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
        {found.playgrounds.map((playground) => (
          <PlaygroundResult key={playground.id} playground={playground} data={data} />
        ))}
      </ul>
    </section>
  );
}

/**
 * A playground in a list, which opens when chosen: its name, and below it its municipality,
 * then `more`, whether the user has visited it, and their rating.
 */
export function PlaygroundResult({
  playground,
  data,
  more,
}: {
  playground: Playground;
  data: PlaygroundData;
  more?: string;
}) {
  const { name, municipality } = playground.properties;
  const visit = visits.value.get(playground.id);
  const visited = isVisited(visit);
  const rating = visited ? visit?.rating : undefined;
  const meta = [data.municipalities[municipality]?.fi, more];
  if (visited) meta.push(t('visited'));
  return (
    <li>
      <button
        type="button"
        class="result"
        onClick={() => chooseResult({ playground: playground.id })}
      >
        <span class={name === undefined ? 'result-name unnamed' : 'result-name'}>
          {name ?? t('unnamed')}
        </span>
        <span class="result-meta">
          {meta.filter(Boolean).join(' · ')}
          {rating !== undefined && (
            <>
              {' · '}
              <span class="result-stars" role="img" aria-label={t('stars')(rating)}>
                {/* Only the given stars, filled as in the details. */}
                {Array.from({ length: rating }, (_, i) => (
                  <Icon key={i} icon={Star} size={14} fill />
                ))}
              </span>
            </>
          )}
        </span>
      </button>
    </li>
  );
}
