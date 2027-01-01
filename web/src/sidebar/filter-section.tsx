import type { TargetedEvent } from 'preact';
import { useId, useMemo } from 'preact/hooks';
import { type PlaygroundData, REVIEW_SITES } from '../data';
import { siteName, t } from '../i18n';
import { Icon } from '../icon';
import { FunnelX } from '../icons';
import { counted, filters, mapTarget, shown } from '../state';
import { saveSetting } from '../store/local';
import { baseFilters, type Filters, isFiltered, readFilters, SOURCES } from './filters';

const RATINGS = [5, 4, 3, 2, 1];
const VISITED = [undefined, false, true] as const;
/** The review filter's choice of any site. No site is named so. */
const ANY_SITE = '*';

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
 * Always there, disabled while no filter is on, so that what is around it doesn't move. It keeps
 * the choice to show every unnamed playground, which isn't a filter.
 */
function ClearFiltersButton() {
  return (
    <button
      type="button"
      class="button"
      disabled={!isFiltered(filters.value)}
      onClick={() => setFilters(baseFilters(filters.peek()))}
    >
      <Icon icon={FunnelX} size={18} />
      {t('clearFilters')}
    </button>
  );
}

function VisitsFilter() {
  return (
    <fieldset class="options">
      <legend>{t('filter.visits')}</legend>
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

function UnnamedFilter() {
  const unnamed = filters.value.unnamed;
  const hintId = useId();
  return (
    <div class="field-with-hint">
      <label class="field">
        {t('filter.unnamed')}
        <select
          value={unnamed ?? ''}
          aria-describedby={unnamed === undefined ? hintId : undefined}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setSome({ unnamed: value === 'all' || value === 'none' ? value : undefined });
          }}
        >
          <option value="all">{t('filter.unnamed.all')}</option>
          <option value="">{t('filter.unnamed.default')}</option>
          <option value="none">{t('filter.unnamed.none')}</option>
        </select>
      </label>
      {unnamed === undefined && (
        <p id={hintId} class="hint">
          {t('filter.unnamed.hint')}
        </p>
      )}
    </div>
  );
}

/** All the filters, and how many playgrounds pass them: the Suodattimet page. */
export function FilterSection({ data }: { data: PlaygroundData }) {
  const current = filters.value;

  // Only choices some playground has. A saved supervised or reviewed filter shows too, so that
  // it can be turned off.
  // A saved municipality without playgrounds was dropped as they loaded (src/app.tsx).
  const options = useMemo(() => {
    const codes = new Set(data.features.map((p) => p.properties.municipality));
    return {
      municipalities: [...codes]
        .map((code) => ({ code, name: data.municipalities[code]?.fi ?? code }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fi')),
      supervised: data.features.some((p) => p.properties.supervised === true),
      sites: [
        ...new Set(data.features.flatMap((p) => (p.properties.reviews ?? []).map((r) => r.site))),
      ],
    };
  }, [data]);
  const supervised = options.supervised || current.supervised;
  const saved = typeof current.reviewed === 'string' ? [current.reviewed] : [];
  const sites = [...new Set([...options.sites, ...saved])]
    .filter((site) => Object.hasOwn(REVIEW_SITES, site))
    .map((site) => ({ site, name: siteName(site, '') }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fi'));
  const reviewed = sites.length > 0 || current.reviewed !== undefined;

  return (
    <div class="filters">
      <div class="filter-count">
        <p>{t('onMap')(shown.value.length, counted.value.length)}</p>
        <ClearFiltersButton />
      </div>

      <VisitsFilter />

      <div class="field-pair">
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
      </div>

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

      {reviewed && (
        <label class="field">
          {t('filter.reviewed')}
          <select
            value={current.reviewed === true ? ANY_SITE : (current.reviewed ?? '')}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setSome({ reviewed: value === ANY_SITE ? true : value || undefined });
            }}
          >
            <option value="">{t('filter.reviewed.all')}</option>
            <option value={ANY_SITE}>{t('filter.reviewed.any')}</option>
            {sites.map(({ site, name }) => (
              <option key={site} value={site}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}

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

      <UnnamedFilter />
    </div>
  );
}
