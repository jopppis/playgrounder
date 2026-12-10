import { FunnelX } from 'lucide';
import type { TargetedEvent } from 'preact';
import { useMemo } from 'preact/hooks';
import { FEATURES, type PlaygroundData } from '../data';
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

/** The filters, and how many playgrounds pass them. */
export function FilterSection({ data }: { data: PlaygroundData }) {
  const current = filters.value;
  const set = (patch: Partial<Filters>) => setFilters({ ...current, ...patch });
  const checked = (event: TargetedEvent<HTMLInputElement>) => event.currentTarget.checked;

  // Only choices some playground has. A saved feature shows too, so that it can be turned off.
  // A saved municipality without playgrounds was dropped as they loaded (src/app.tsx).
  const options = useMemo(() => {
    const codes = new Set(data.features.map((p) => p.properties.municipality));
    return {
      municipalities: [...codes]
        .map((code) => ({ code, name: data.municipalities[code]?.fi ?? code }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fi')),
      features: FEATURES.filter((f) =>
        data.features.some((p) => p.properties.features?.includes(f)),
      ),
      supervised: data.features.some((p) => p.properties.supervised === true),
    };
  }, [data]);
  const features = FEATURES.filter(
    (f) => options.features.includes(f) || current.features?.includes(f),
  );
  const supervised = options.supervised || current.supervised;

  return (
    <div class="filters">
      <div class="filter-count">
        <p>{t('onMap')(shown.value.length, data.features.length)}</p>
        {/* Always there, so that the filters below don't move when one is set. */}
        <button
          type="button"
          class="button"
          disabled={!isFiltered(current)}
          onClick={() => setFilters({})}
        >
          <Icon icon={FunnelX} size={18} />
          {t('clearFilters')}
        </button>
      </div>

      <fieldset class="options">
        <legend>{t('filter.visits')}</legend>
        <div class="segmented">
          {VISITED.map((value) => (
            <label key={String(value)} class="segment">
              <input
                type="radio"
                name="filter-visited"
                checked={current.visited === value}
                onChange={() => set({ visited: value })}
              />
              {t(
                value === undefined ? 'filter.all' : value ? 'filter.visited' : 'filter.unvisited',
              )}
            </label>
          ))}
        </div>
      </fieldset>

      <label class="field">
        {t('rating')}
        <select
          value={String(current.rating ?? '')}
          onChange={(event) => {
            const value = event.currentTarget.value;
            set({ rating: value === 'none' ? value : Number(value) || undefined });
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

      {(supervised || features.length > 0) && (
        <fieldset class="options">
          <legend>{t('filter.has')}</legend>
          {supervised && (
            <label class="check">
              <input
                type="checkbox"
                checked={current.supervised === true}
                onChange={(event) => set({ supervised: checked(event) || undefined })}
              />
              {t('supervised.yes')}
            </label>
          )}
          {features.map((feature) => (
            <label key={feature} class="check">
              <input
                type="checkbox"
                checked={current.features?.includes(feature) ?? false}
                onChange={(event) =>
                  set({
                    features: checked(event)
                      ? [...(current.features ?? []), feature]
                      : current.features?.filter((f) => f !== feature),
                  })
                }
              />
              {t(`feature.${feature}`)}
            </label>
          ))}
        </fieldset>
      )}

      <label class="field">
        {t('municipality')}
        <select
          value={current.municipality ?? ''}
          onChange={(event) => {
            const code = event.currentTarget.value || undefined;
            set({ municipality: code });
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
            set({ source: SOURCES.find((s) => s === event.currentTarget.value) })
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

      <label class="check">
        <input
          type="checkbox"
          checked={current.hideUnnamed === true}
          onChange={(event) => set({ hideUnnamed: checked(event) || undefined })}
        />
        {t('filter.hideUnnamed')}
      </label>
    </div>
  );
}
