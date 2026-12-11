// The page about the app, in the sidebar: what it is, a link to the legend of the map's
// symbols, its source code, where to send feedback and report security issues (SECURITY.md),
// and the credits and licences of the data and the libraries it uses (docs/data.md, "Sources
// and licences").

import { ExternalLink } from 'lucide';
import type { ComponentChildren } from 'preact';
import { t } from '../i18n';
import { Icon } from '../icon';
import { NavRow } from './pages';

const REPO = 'https://github.com/jopppis/playgrounder';
const EMAIL = 'leikkipuistokartta@vjoe.fi';

const LICENCES = {
  odbl: { name: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' },
  ccby: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
  ofl: { name: 'SIL OFL 1.1', url: 'https://openfontlicense.org/' },
  mit: { name: 'MIT', url: 'https://opensource.org/license/mit' },
};

type Licence = keyof typeof LICENCES;

/** What the credits are for, and each one's text and licence. */
const DATA: { title: () => string; credits: [text: () => string, licence?: Licence][] }[] = [
  {
    title: () => t('credit.playgrounds'),
    credits: [
      [() => t('credit.osm'), 'odbl'],
      [() => t('credit.helsinki'), 'ccby'],
      [() => t('credit.tampere'), 'ccby'],
      [() => t('credit.turku'), 'ccby'],
      [() => t('credit.oulu'), 'ccby'],
    ],
  },
  { title: () => t('credit.boundaries'), credits: [[() => t('credit.statFi'), 'ccby']] },
  {
    title: () => t('credit.baseMap'),
    credits: [
      [() => t('credit.protomaps'), 'odbl'],
      [() => t('credit.font'), 'ofl'],
      [() => t('credit.mapIcons'), 'mit'],
    ],
  },
  { title: () => t('credit.aerial'), credits: [[() => t('credit.esri')]] },
];

/** The libraries in the app's JavaScript, and their licences. */
const LIBRARIES = [
  ['MapLibre GL JS', 'BSD-3-Clause'],
  ['PMTiles', 'BSD-3-Clause'],
  ['Protomaps Basemaps', 'BSD-3-Clause'],
  ['fflate', 'MIT'],
  ['Preact', 'MIT'],
  ['Preact Signals', 'MIT'],
  ['idb', 'ISC'],
  ['Lucide', 'ISC'],
];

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
      {/* A row like those on the home page. */}
      <ul class="nav">
        <NavRow page="legend" />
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

      <dl class="credits">
        {DATA.map(({ title, credits }) => (
          <div key={title()}>
            <dt>{title()}</dt>
            {credits.map(([text, licence]) => (
              <dd key={text()}>
                {text()}
                {licence && (
                  <>
                    {', '}
                    <OutLink href={LICENCES[licence].url}>{LICENCES[licence].name}</OutLink>
                  </>
                )}
              </dd>
            ))}
          </div>
        ))}
        <div>
          <dt>{t('libraries')}</dt>
          {LIBRARIES.map(([name, licence]) => (
            <dd key={name}>
              {name}, {licence}
            </dd>
          ))}
        </div>
      </dl>
    </div>
  );
}

/** A link that leaves the app: it opens in a new tab, with the icon that says so after it. */
function OutLink({ href, children }: { href: string; children: ComponentChildren }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
      <Icon icon={ExternalLink} size={16} />
    </a>
  );
}
