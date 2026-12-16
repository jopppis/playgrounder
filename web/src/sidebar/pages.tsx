// The sidebar's pages besides home, and what opens them: the home page's shortcuts, and the
// rows of Valikko's list and of the about page, which has the legend and the licences.

import {
  ChartColumn,
  ChevronRight,
  Compass,
  HardDrive,
  type IconNode,
  Info,
  MapPinPen,
  Menu,
  Scale,
  Shapes,
  SlidersHorizontal,
} from 'lucide';
import { t } from '../i18n';
import { Icon } from '../icon';
import { filters, menuOpen, type SidebarPage } from '../state';
import { isFiltered } from './filters';
import { openMenu, openPage } from './navigation';

/** The pages besides home: their icons and titles. */
export const PAGES: Record<
  Exclude<SidebarPage, 'home'>,
  { icon: IconNode; title: () => string }
> = {
  nearest: { icon: Compass, title: () => t('nearestTitle') },
  filters: { icon: SlidersHorizontal, title: () => t('filters') },
  stats: { icon: ChartColumn, title: () => t('stats') },
  edits: { icon: MapPinPen, title: () => t('editsTitle') },
  data: { icon: HardDrive, title: () => t('myData') },
  about: { icon: Info, title: () => t('aboutTitle') },
  legend: { icon: Shapes, title: () => t('legendTitle') },
  licences: { icon: Scale, title: () => t('licencesTitle') },
};

/**
 * A row that opens a page, with its icon, its title and what it holds now. Back on that page
 * returns the focus to it (src/sidebar/sidebar.tsx).
 */
export function NavRow({ page, value }: { page: Exclude<SidebarPage, 'home'>; value?: string }) {
  const { icon, title } = PAGES[page];
  return (
    <li>
      <button type="button" class="nav-row" data-page={page} onClick={() => openPage(page)}>
        <Icon icon={icon} size={22} />
        <span class="nav-text">
          <span class="nav-title">{title()}</span>
          {value && <span class="nav-value">{value}</span>}
        </span>
        <Icon icon={ChevronRight} size={20} />
      </button>
    </li>
  );
}

/**
 * The home page's shortcuts: Lähimmät, Suodattimet, Tilastot, Omat tiedot and Valikko, which
 * lists the other pages and leaves the row while the list is open. Suodattimet is filled while
 * filters are on. Only Omat tiedot and Valikko show when the playgrounds failed to load.
 */
export function Shortcuts({ loaded }: { loaded: boolean }) {
  return (
    <nav class="shortcuts" aria-label={t('pages')}>
      <ul>
        {loaded && <Shortcut page="nearest" label={t('nearestShort')} />}
        {loaded && <Shortcut page="filters" on={isFiltered(filters.value)} />}
        {loaded && <Shortcut page="stats" />}
        <Shortcut page="data" />
        {!menuOpen.value && (
          <li>
            <button
              type="button"
              class="shortcut"
              data-menu
              aria-expanded="false"
              onClick={openMenu}
            >
              <Icon icon={Menu} size={24} />
              {t('menu')}
            </button>
          </li>
        )}
      </ul>
    </nav>
  );
}

function Shortcut({
  page,
  label,
  on = false,
}: {
  page: 'nearest' | 'filters' | 'stats' | 'data';
  /** A shorter label than the page's title, which is then the button's name. */
  label?: string;
  on?: boolean;
}) {
  const { icon, title } = PAGES[page];
  const name = on ? `${title()}, ${t('filtersOn')}` : label && title();
  return (
    <li>
      <button
        type="button"
        class={on ? 'shortcut on' : 'shortcut'}
        data-page={page}
        // The fill shows it's on, and the name says so. The name starts with the label.
        aria-label={name || undefined}
        onClick={() => openPage(page)}
      >
        <Icon icon={icon} size={24} />
        {label ?? title()}
      </button>
    </li>
  );
}
