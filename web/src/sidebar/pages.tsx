// The sidebar's pages besides home, and the row that opens one. The home page lists them in
// rows, and the about page has the rows of the legend and the licences.

import {
  ChartColumn,
  ChevronRight,
  HardDrive,
  type IconNode,
  Info,
  List,
  MapPinPen,
  Scale,
  Shapes,
  SlidersHorizontal,
} from 'lucide';
import { t } from '../i18n';
import { Icon } from '../icon';
import type { SidebarPage } from '../state';
import { openPage } from './navigation';

/** The pages besides home: their icons and titles. */
export const PAGES: Record<
  Exclude<SidebarPage, 'home'>,
  { icon: IconNode; title: () => string }
> = {
  nearest: { icon: List, title: () => t('nearestTitle') },
  filters: { icon: SlidersHorizontal, title: () => t('allFilters') },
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
