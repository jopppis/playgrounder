import { computed } from '@preact/signals';
import { ChevronLeft, ChevronRight } from 'lucide';
import { useRef, useState } from 'preact/hooks';
import type { PlaygroundData } from '../data';
import { t } from '../i18n';
import { Icon } from '../icon';
import { filters, mapCentre, shown } from '../state';
import { isFiltered } from './filters';
import { nearestFirst } from './nearest';
import { PlaygroundResult } from './search-results';

/** How many playgrounds a page of the list has. */
const PAGE_SIZE = 20;

/** The playgrounds that pass the filters, nearest to the map's centre first. */
const nearest = computed(() => nearestFirst(shown.value, mapCentre.value));

/**
 * The playgrounds on the map, nearest to the map's centre first, a page at a time. When the
 * map moves or the filters change, the list starts again from the first page.
 */
export function NearestSection({ data }: { data: PlaygroundData }) {
  const all = nearest.value;
  // The page the user went to in this list. Another list starts at the first page.
  const [paging, setPaging] = useState({ list: all, page: 0 });
  const page = paging.list === all ? paging.page : 0;
  const list = useRef<HTMLUListElement>(null);

  if (all.length === 0) return <p>{t('noneShown')}</p>;

  const first = page * PAGE_SIZE;
  const items = all.slice(first, first + PAGE_SIZE);
  const pages = Math.ceil(all.length / PAGE_SIZE);
  const goToPage = (next: number) => {
    setPaging({ list: all, page: next });
    // The new page shows from its top, with the focus on its first playground, as the button
    // may now be disabled.
    setTimeout(() => {
      list.current?.closest('.panel')?.scrollTo({ top: 0 });
      list.current?.querySelector('button')?.focus({ preventScroll: true });
    });
  };

  return (
    <div class="results">
      <p class="hint">{t('nearestText')}</p>
      {isFiltered(filters.value) && <p class="hint">{t('onlyFiltered')}</p>}
      {pages > 1 && <p role="status">{t('range')(first + 1, first + items.length, all.length)}</p>}
      <ul ref={list}>
        {items.map(({ playground, km }) => (
          <PlaygroundResult
            key={playground.id}
            playground={playground}
            data={data}
            more={t('distance')(km)}
          />
        ))}
      </ul>
      {pages > 1 && (
        <div class="pager">
          <button
            type="button"
            class="button"
            disabled={page === 0}
            onClick={() => goToPage(page - 1)}
          >
            <Icon icon={ChevronLeft} size={18} />
            {t('previousPage')}
          </button>
          <button
            type="button"
            class="button"
            disabled={page === pages - 1}
            onClick={() => goToPage(page + 1)}
          >
            {t('nextPage')}
            <Icon icon={ChevronRight} size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
