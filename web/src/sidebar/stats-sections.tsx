import { computed } from '@preact/signals';
import { Navigation } from 'lucide';
import type { PlaygroundData } from '../data';
import { t } from '../i18n';
import { Icon } from '../icon';
import { filters, goTo, mapView, playgrounds, visitedIds, visits } from '../state';
import { matchesPlace } from './filters';
import { byYear, municipalityAt, nearest, type Progress, progress } from './stats';

/** From this zoom in, the progress of the municipality at the map's centre shows. */
const MUNICIPALITY_ZOOM = 9;

const totals = computed(() => progress(playgrounds.value?.features ?? [], visitedIds.value));

/**
 * Visited out of all in Finland and in the municipality on the map, and the nearest unvisited
 * playground to the map's centre. That one passes the filters on the playground itself.
 */
export function VisitedSection({ data }: { data: PlaygroundData }) {
  const { all, byMunicipality } = totals.value;
  const view = mapView.value;
  const centre = view && ([view.lon, view.lat] as const);
  const here = centre && view.zoom >= MUNICIPALITY_ZOOM ? municipalityAt(data, centre) : undefined;
  const herePlace = here === undefined ? undefined : data.municipalities[here];
  const visited = visitedIds.value;
  const current = filters.value;
  const next =
    centre && nearest(data.features, centre, (p) => !visited.has(p.id) && matchesPlace(p, current));

  return (
    <section aria-labelledby="visited-title">
      <h2 id="visited-title">{t('visitedTitle')}</h2>
      <ul class="progress-list main">
        <ProgressItem label={t('finland')} progress={all} />
        {here && herePlace && (
          <ProgressItem label={herePlace.fi} progress={byMunicipality.get(here)} />
        )}
      </ul>
      <button
        type="button"
        class="button primary with-icon full-width"
        disabled={!next}
        onClick={() => next && goTo({ playground: next.id })}
      >
        <Icon icon={Navigation} size={18} />
        {t('nearestUnvisited')}
      </button>
    </section>
  );
}

/** Visited out of all in Finland, at the top of the statistics. */
export function FinlandSection() {
  return (
    <section aria-labelledby="finland-title">
      <h2 id="finland-title">{t('visitedTitle')}</h2>
      <ul class="progress-list main">
        <ProgressItem label={t('finland')} progress={totals.value.all} />
      </ul>
    </section>
  );
}

/** The municipalities where the user has visited a playground, by name. */
export function MunicipalitySection({ data }: { data: PlaygroundData }) {
  const rows = [...totals.value.byMunicipality]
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
  const years = byYear(visits.value.values());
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
