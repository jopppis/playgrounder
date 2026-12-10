import { FunnelX } from 'lucide';
import type { TargetedEvent } from 'preact';
import { useMemo } from 'preact/hooks';
import type { PlaygroundData } from '../data';
import { t } from '../i18n';
import { Icon } from '../icon';
import { filters, mapTarget, shown } from '../state';
import { saveSetting } from '../store/local';
import { type Filters, isFiltered, readFilters, SOURCES } from './filters';

const RATINGS = [5, 4, 3, 2, 1];
const VISITED = [undefined, false, true] as const;

/** Sets the filters and saves them. */
export function setFilters(next: Filters): void {
  filters.value = readFilters(next);
  void saveSetting('filters', filters.value);
}

/** Changes some of the filters and keeps the rest. */
function setSome(patch: Partial<Filters>): void {
  setFilters({ ...filters.peek(), ...patch });
}

const checked = (event: TargetedEvent<HTMLInputElement>) => event.currentTarget.checked;

/**
 * The main filters on the home page: visits and hide unnamed, and the button that clears all
 * of them. The filters page has these and the rest.
 */
export function HomeFilters() {
  return (
    <section class="filters home-filters" aria-labelledby="filters-title">
      <h2 id="filters-title">{t('filters')}</h2>
      {/* The heading says what they are. */}
      <VisitsFilter legendHidden />
      <HideUnnamedFilter />
      <ClearFiltersButton />
    </section>
  );
}

/** Always there, disabled while no filter is on, so that what is around it doesn't move. */
function ClearFiltersButton() {
  return (
    <button
      type="button"
      class="button"
      disabled={!isFiltered(filters.value)}
      onClick={() => setFilters({})}
    >
      <Icon icon={FunnelX} size={18} />
      {t('clearFilters')}
    </button>
  );
}

function VisitsFilter({ legendHidden = false }: { legendHidden?: boolean }) {
  return (
    <fieldset class="options">
      <legend class={legendHidden ? 'visually-hidden' : undefined}>{t('filter.visits')}</legend>
      <div class="segmented">
        {VISITED.map((value) => (
          <label key={String(value)} class="segment">
            <input
              type="radio"
              name="filter-visited"
              checked={filters.value.visited === value}
              onChange={() => setSome({ visited: value })}
            />
            {t(value === undefined ? 'filter.all' : value ? 'filter.visited' : 'filter.unvisited')}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function HideUnnamedFilter() {
  return (
    <label class="check">
      <input
        type="checkbox"
        checked={filters.value.hideUnnamed === true}
        onChange={(event) => setSome({ hideUnnamed: checked(event) || undefined })}
      />
      {t('filter.hideUnnamed')}
    </label>
  );
}

/** All the filters, and how many playgrounds pass them. */
export function FilterSection({ data }: { data: PlaygroundData }) {
  const current = filters.value;

  // Only choices some playground has. A saved supervised filter shows too, so that it can be
  // turned off.
  // A saved municipality without playgrounds was dropped as they loaded (src/app.tsx).
  const options = useMemo(() => {
    const codes = new Set(data.features.map((p) => p.properties.municipality));
    return {
      municipalities: [...codes]
        .map((code) => ({ code, name: data.municipalities[code]?.fi ?? code }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fi')),
      supervised: data.features.some((p) => p.properties.supervised === true),
    };
  }, [data]);
  const supervised = options.supervised || current.supervised;

  return (
    <div class="filters">
      <div class="filter-count">
        <p>{t('onMap')(shown.value.length, data.features.length)}</p>
        <ClearFiltersButton />
      </div>

      <VisitsFilter />

      <label class="field">
        {t('rating')}
        <select
          value={String(current.rating ?? '')}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setSome({ rating: value === 'none' ? value : Number(value) || undefined });
          }}
        >
          <option value="">{t('filter.all')}</option>
          {RATINGS.map((n) => (
            <option key={n} value={n}>
              {t('filter.atLeast')(n)}
            </option>
          ))}
          <option value="none">{t('filter.noRating')}</option>
        </select>
      </label>

      {supervised && (
        <fieldset class="options">
          <legend>{t('filter.has')}</legend>
          <label class="check">
            <input
              type="checkbox"
              checked={current.supervised === true}
              onChange={(event) => setSome({ supervised: checked(event) || undefined })}
            />
            {t('supervised.yes')}
          </label>
        </fieldset>
      )}

      <label class="field">
        {t('municipality')}
        <select
          value={current.municipality ?? ''}
          onChange={(event) => {
            const code = event.currentTarget.value || undefined;
            setSome({ municipality: code });
            // The map goes to its playgrounds. On a phone the sidebar stays open for more
            // filters.
            if (code) mapTarget.value = { municipality: code };
          }}
        >
          <option value="">{t('filter.allMunicipalities')}</option>
          {options.municipalities.map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </label>

      <label class="field">
        {t('filter.source')}
        <select
          value={current.source ?? ''}
          onChange={(event) =>
            setSome({ source: SOURCES.find((s) => s === event.currentTarget.value) })
          }
        >
          <option value="">{t('filter.allSources')}</option>
          {SOURCES.map((source) => (
            <option key={source} value={source}>
              {t(`filter.source.${source}`)}
            </option>
          ))}
        </select>
      </label>

      <HideUnnamedFilter />
    </div>
  );
}
