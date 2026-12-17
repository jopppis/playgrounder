import { computed, signal } from '@preact/signals';
import type { PlaygroundData } from '../data';
import { t } from '../i18n';
import { counted, filters, mapView, shown, visitedIds, visits } from '../state';
import { isFiltered } from './filters';
import { byYear, municipalityAt, type Progress, progress } from './stats';

/** From this zoom in, the progress of the municipality at the map's centre shows. */
const MUNICIPALITY_ZOOM = 9;

/** The playgrounds the counts count, without the filters. */
const allTotals = computed(() => progress(counted.value, visitedIds.value));
/** The same for the playgrounds that pass the filters: the ones on the map. */
const shownTotals = computed(() => progress(shown.value, visitedIds.value));

/** Whether the user chose to apply the filters to the statistics page. It starts off. */
const statsFiltered = signal(false);
/** Whether the statistics page counts only the playgrounds that pass the filters. */
const statsUseFilters = computed(() => statsFiltered.value && isFiltered(filters.value));
const statsTotals = computed(() => (statsUseFilters.value ? shownTotals.value : allTotals.value));
/** The visits the statistics page counts by year. */
const statsVisits = computed(() => {
  if (!statsUseFilters.value) return [...visits.value.values()];
  const ids = new Set(shown.value.map((p) => p.id));
  return [...visits.value].filter(([id]) => ids.has(id)).map(([, visit]) => visit);
});

/**
 * Visited out of the playgrounds on the map, which pass the filters, in the municipality at
 * the map's centre. It shows only when the map is zoomed in on a municipality where some
 * playgrounds pass the filters. All of Finland is only on the statistics page: nobody visits
 * every playground there.
 */
export function VisitedSection({ data }: { data: PlaygroundData }) {
  const view = mapView.value;
  const centre = view && ([view.lon, view.lat] as const);
  const here = centre && view.zoom >= MUNICIPALITY_ZOOM ? municipalityAt(data, centre) : undefined;
  const herePlace = here === undefined ? undefined : data.municipalities[here];
  const hereProgress = here === undefined ? undefined : shownTotals.value.byMunicipality.get(here);
  if (!herePlace || !hereProgress) return null;

  return (
    <section class="home-progress" aria-labelledby="visited-title">
      {/* The municipality and the numbers say what it is. */}
      <h2 id="visited-title" class="visually-hidden">
        {t('visitedTitle')}
      </h2>
      <div class="progress">
        <span class="progress-place">{herePlace.fi}</span>
        <span>{t('visitedFraction')(hereProgress.visited, hereProgress.total)}</span>
        <progress
          value={hereProgress.visited}
          max={Math.max(hereProgress.total, 1)}
          aria-hidden="true"
        />
      </div>
      {isFiltered(filters.value) && <p class="hint">{t('onlyFiltered')}</p>}
    </section>
  );
}

/** Applies the filters to the statistics. It shows only while filters are on. */
export function StatsFilterToggle() {
  if (!isFiltered(filters.value)) return null;
  return (
    <label class="check">
      <input
        type="checkbox"
        checked={statsFiltered.value}
        onChange={(event) => {
          statsFiltered.value = event.currentTarget.checked;
        }}
      />
      {t('countOnlyFiltered')}
    </label>
  );
}

/** Visited out of all in Finland, at the top of the statistics. */
export function FinlandSection() {
  return (
    <section aria-labelledby="finland-title">
      <h2 id="finland-title">{t('visitedTitle')}</h2>
      <ul class="progress-list main">
        <ProgressItem label={t('finland')} progress={statsTotals.value.all} />
      </ul>
    </section>
  );
}

/** The municipalities where the user has visited a playground, by name. */
export function MunicipalitySection({ data }: { data: PlaygroundData }) {
  const rows = [...statsTotals.value.byMunicipality]
    .filter(([, p]) => p.visited > 0)
    .map(([code, p]) => ({ code, name: data.municipalities[code]?.fi ?? code, progress: p }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fi'));
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="municipalities-title">
      <h2 id="municipalities-title">{t('byMunicipality')}</h2>
      <ul class="progress-list">
        {rows.map((row) => (
          <ProgressItem key={row.code} label={row.name} progress={row.progress} />
        ))}
      </ul>
    </section>
  );
}

export function YearSection() {
  const years = byYear(statsVisits.value);
  if (years.length === 0) return null;
  return (
    <section aria-labelledby="years-title">
      <h2 id="years-title">{t('byYear')}</h2>
      <table class="years">
        <thead>
          <tr>
            <th scope="col">{t('year')}</th>
            <th scope="col">{t('visits')}</th>
            <th scope="col">{t('newPlaygrounds')}</th>
          </tr>
        </thead>
        <tbody>
          {years.map((year) => (
            <tr key={year.year}>
              <th scope="row">{year.year}</th>
              <td>{year.visits}</td>
              <td>{year.firsts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** A name, visited out of all, and a bar. The numbers say what the bar shows. */
function ProgressItem({ label, progress }: { label: string; progress?: Progress }) {
  const { visited, total } = progress ?? { visited: 0, total: 0 };
  return (
    <li class="progress">
      <span>{label}</span>
      <span>{t('fraction')(visited, total)}</span>
      <progress value={visited} max={Math.max(total, 1)} aria-hidden="true" />
    </li>
  );
}
