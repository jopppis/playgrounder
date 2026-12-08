import { t } from './i18n';
import { playgrounds } from './state';

/**
 * The app's name and the number of playgrounds, or why they didn't load. Search, filters and
 * stats join them in step 21.
 */
export function Sidebar({ failed }: { failed: boolean }) {
  const count = playgrounds.value?.features.length;
  return (
    <header class="sidebar">
      <h1>Leikkipuistokartta</h1>
      {count !== undefined && <p>{t('playgroundCount')(count)}</p>}
      {failed && <p role="alert">{t('loadFailed')}</p>}
    </header>
  );
}
