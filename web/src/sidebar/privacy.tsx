// The privacy notice, a page of the sidebar that the about page links to: who runs the site,
// what stays in the browser, what bunny.net logs, which other services see the user's IP
// address, and the user's rights under the GDPR. Update its date when its content changes.

import { lang, t } from '../i18n';
import { EMAIL, OutLink } from './about';

const BUNNY_POLICY = 'https://bunny.net/privacy/';
const ESRI_POLICY = 'https://www.esri.com/en-us/privacy/overview';
const OMBUDSMAN = { fi: 'https://tietosuoja.fi/', en: 'https://tietosuoja.fi/en' };

export function Privacy() {
  return (
    <div class="privacy">
      <p>{t('privacy.updated')}</p>
      <section aria-labelledby="privacy-controller">
        <h2 id="privacy-controller">{t('privacy.controller')}</h2>
        <p>
          {t('privacy.controllerText')} <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
        </p>
      </section>
      <section aria-labelledby="privacy-browser">
        <h2 id="privacy-browser">{t('privacy.browser')}</h2>
        <p>{t('privacy.browserText')}</p>
      </section>
      <section aria-labelledby="privacy-location">
        <h2 id="privacy-location">{t('privacy.location')}</h2>
        <p>{t('privacy.locationText')}</p>
      </section>
      <section aria-labelledby="privacy-logs">
        <h2 id="privacy-logs">{t('privacy.logs')}</h2>
        <p>{t('privacy.logsText')}</p>
        <p>{t('privacy.logsBasis')}</p>
        <p class="external-link">
          <OutLink href={BUNNY_POLICY}>{t('privacy.bunnyPolicy')}</OutLink>
        </p>
      </section>
      <section aria-labelledby="privacy-tracking">
        <h2 id="privacy-tracking">{t('privacy.tracking')}</h2>
        <p>{t('privacy.trackingText')}</p>
      </section>
      <section aria-labelledby="privacy-others">
        <h2 id="privacy-others">{t('privacy.others')}</h2>
        <p>{t('privacy.esriText')}</p>
        <p class="external-link">
          <OutLink href={ESRI_POLICY}>{t('privacy.esriPolicy')}</OutLink>
        </p>
        <p>{t('privacy.othersText')}</p>
      </section>
      <section aria-labelledby="privacy-rights">
        <h2 id="privacy-rights">{t('privacy.rights')}</h2>
        <p>{t('privacy.rightsText')}</p>
        <p class="external-link">
          <OutLink href={OMBUDSMAN[lang.value]}>{t('privacy.ombudsman')}</OutLink>
        </p>
      </section>
    </div>
  );
}
