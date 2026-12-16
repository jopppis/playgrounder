// The credits and licences of the data and the libraries the app uses, a page of the sidebar
// that the about page links to (docs/data.md, "Sources and licences").

import { t } from '../i18n';
import { OutLink } from './about';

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
  ['Phosphor Icons', 'MIT'],
  // The check on a visited playground's marker (src/map/markers.ts).
  ['Lucide', 'ISC'],
];

export function Licences() {
  return (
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
  );
}
