// The page about the app, in the sidebar: what it is, links to the legend of the map's symbols
// and to the sources and licences of its data and libraries (src/sidebar/licences.tsx), its
// source code, the privacy notice (src/sidebar/privacy.tsx), and where to send feedback and
// report security issues (SECURITY.md).

import type { ComponentChildren } from 'preact';
import { t } from '../i18n';
import { Icon } from '../icon';
import { ArrowSquareOut } from '../icons';
import { NavRow } from './pages';

const REPO = 'https://github.com/jopppis/playgrounder';
export const EMAIL = 'leikkipuistokartta@vjoe.fi';

/**
 * The version and the hash of the commit the app was built from, which the build writes into
 * index.html (vite.config.ts), or undefined when it didn't. The version is `unreleased` when
 * the build has changes that no release has yet.
 */
function buildVersion(): { version: string; commit: string } | undefined {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="build"]');
  const [version, commit] = meta?.content.split(' ') ?? [];
  return version && commit ? { version, commit } : undefined;
}

export function About() {
  const build = buildVersion();
  return (
    <div class="about">
      <p>{t('aboutText')}</p>
      {/* Rows like those on the home page. */}
      <ul class="nav">
        <NavRow page="legend" />
        <NavRow page="licences" />
        <NavRow page="privacy" />
      </ul>
      <p>{t('openSource')}</p>
      <p class="external-link">
        <OutLink href={REPO}>{t('sourceCode')}</OutLink>
      </p>
      {build && (
        <p class="external-link">
          {build.version === 'unreleased' ? (
            t('unreleasedVersion')
          ) : (
            <>
              {t('version')}{' '}
              <OutLink href={`${REPO}/releases/tag/v${build.version}`}>{build.version}</OutLink>
            </>
          )}
          , <OutLink href={`${REPO}/commit/${build.commit}`}>{build.commit.slice(0, 7)}</OutLink>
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
      <Icon icon={ArrowSquareOut} size={16} />
    </a>
  );
}
