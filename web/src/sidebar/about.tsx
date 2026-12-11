// The page about the app, in the sidebar: what it is, links to the legend of the map's symbols
// and to the sources and licences of its data and libraries (src/sidebar/licences.tsx), its
// source code, and where to send feedback and report security issues (SECURITY.md).

import { ExternalLink } from 'lucide';
import type { ComponentChildren } from 'preact';
import { t } from '../i18n';
import { Icon } from '../icon';
import { NavRow } from './pages';

const REPO = 'https://github.com/jopppis/playgrounder';
const EMAIL = 'leikkipuistokartta@vjoe.fi';

/**
 * The date and hash of the commit the app was built from, which the build writes into
 * index.html (vite.config.ts), or undefined when it didn't.
 */
function buildVersion(): { date: string; commit: string } | undefined {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="build"]');
  const [date, commit] = meta?.content.split(' ') ?? [];
  return date && commit ? { date, commit } : undefined;
}

export function About() {
  const version = buildVersion();
  return (
    <div class="about">
      <p>{t('aboutText')}</p>
      {/* Rows like those on the home page. */}
      <ul class="nav">
        <NavRow page="legend" />
        <NavRow page="licences" />
      </ul>
      <p>{t('openSource')}</p>
      <p class="external-link">
        <OutLink href={REPO}>{t('sourceCode')}</OutLink>
      </p>
      {version && (
        <p class="external-link">
          {t('version')(version.date)}{' '}
          <OutLink href={`${REPO}/commit/${version.commit}`}>{version.commit.slice(0, 7)}</OutLink>
        </p>
      )}
      <p>
        {t('contact')} <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
      </p>
    </div>
  );
}

/** A link that leaves the app: it opens in a new tab, with the icon that says so after it. */
export function OutLink({ href, children }: { href: string; children: ComponentChildren }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
      <Icon icon={ExternalLink} size={16} />
    </a>
  );
}
