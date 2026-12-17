// The sidebar's pages besides home, and what opens them: the home page's shortcuts, and the
// rows of Valikko's list and of the about page, which has the legend, the licences and the
// privacy notice.

import { formatNumber, t } from '../i18n';
import { Icon } from '../icon';
import {
  CaretRight,
  ChartBar,
  Compass,
  Database,
  type IconShape,
  Info,
  List,
  MapPinLine,
  Scales,
  Shapes,
  ShieldCheck,
  SlidersHorizontal,
} from '../icons';
import { filters, menuOpen, type SidebarPage } from '../state';
import { filterCount } from './filters';
import { backupDue } from './my-data';
import { openMenu, openPage } from './navigation';

/** The pages besides home: their icons and titles. */
export const PAGES: Record<
  Exclude<SidebarPage, 'home'>,
  { icon: IconShape; title: () => string }
> = {
  nearest: { icon: Compass, title: () => t('nearestTitle') },
  filters: { icon: SlidersHorizontal, title: () => t('filters') },
  stats: { icon: ChartBar, title: () => t('stats') },
  edits: { icon: MapPinLine, title: () => t('editsTitle') },
  data: { icon: Database, title: () => t('myData') },
  about: { icon: Info, title: () => t('aboutTitle') },
  legend: { icon: Shapes, title: () => t('legendTitle') },
  licences: { icon: Scales, title: () => t('licencesTitle') },
  privacy: { icon: ShieldCheck, title: () => t('privacyTitle') },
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
        <Icon icon={CaretRight} size={20} />
      </button>
    </li>
  );
}

/**
 * The home page's shortcuts, each an icon in a circle over its label: Lähimmät, Suodattimet,
 * Tilastot, Omat tiedot and Valikko, which lists the other pages and leaves the row while the
 * list is open. A badge on Suodattimet counts the filters that are on, and one on Omat tiedot
 * shows that a backup is due. Only Omat tiedot and Valikko show when the playgrounds failed to
 * load.
 */
export function Shortcuts({ loaded }: { loaded: boolean }) {
  return (
    <nav class="shortcuts" aria-label={t('pages')}>
      <ul>
        {loaded && <Shortcut page="nearest" label={t('nearestShort')} />}
        {loaded && <Shortcut page="filters" count={filterCount(filters.value)} />}
        {loaded && <Shortcut page="stats" />}
        <Shortcut page="data" due={backupDue.value} />
        {!menuOpen.value && (
          <li>
            <button
              type="button"
              class="shortcut"
              data-menu
              aria-expanded="false"
              onClick={openMenu}
            >
              <span class="shortcut-disc">
                <Icon icon={List} size={24} />
              </span>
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
  count = 0,
  due = false,
}: {
  page: 'nearest' | 'filters' | 'stats' | 'data';
  /** A shorter label than the page's title, which is then the button's name. */
  label?: string;
  /** How many filters are on, which a badge shows. */
  count?: number;
  /** Whether a backup is due, which a badge without a number shows. */
  due?: boolean;
}) {
  const { icon, title } = PAGES[page];
  const name =
    count > 0
      ? `${title()}, ${t('filtersOn')(count)}`
      : due
        ? `${title()}, ${t('backupDue')}`
        : label && title();
  return (
    <li>
      <button
        type="button"
        class="shortcut"
        data-page={page}
        // The badge shows how many filters are on, or that a backup is due, and the name says
        // so. It starts with the label.
        aria-label={name || undefined}
        onClick={() => openPage(page)}
      >
        <span class="shortcut-disc">
          <Icon icon={icon} size={24} />
          {count > 0 && (
            <span class="badge" aria-hidden="true">
              {formatNumber(count)}
            </span>
          )}
          {due && <span class="badge dot" aria-hidden="true" />}
        </span>
        {label ?? title()}
      </button>
    </li>
  );
}
