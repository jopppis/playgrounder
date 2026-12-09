// The hint to add the app to the Home Screen of an iPhone or iPad (plan step 24).
//
// There the browser deletes a site's data after a week without use, but an app on the Home
// Screen counts its own days of use. That app doesn't share the browser's data, so a user who
// already has data moves it with a backup.
//
// The hint shows at the top of the sidebar until the user hides it, and then in "Omat tiedot".

import { signal } from '@preact/signals';
import { t } from '../i18n';
import { edits, visits } from '../state';
import { saveSetting } from '../store/local';

/** Whether the user hid the hint at the top of the sidebar. The app loads it from the settings. */
export const installHintHidden = signal(false);

/** iPhone, iPad and iPod. An iPad reports itself as a Mac, which has no touch screen. */
export function isIos(userAgent: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/** On an iPhone or iPad, in the browser and not as an app from the Home Screen. */
const inIosBrowser =
  typeof navigator === 'object' &&
  isIos(navigator.userAgent, navigator.maxTouchPoints) &&
  !matchMedia('(display-mode: standalone)').matches &&
  !(navigator as { standalone?: boolean }).standalone;

/** At the top of the sidebar, until hidden. */
export function InstallReminder() {
  if (!inIosBrowser || installHintHidden.value) return null;
  return (
    <section class="reminder">
      <InstallText />
      <button type="button" class="button" onClick={hide}>
        {t('hide')}
      </button>
    </section>
  );
}

/** In "Omat tiedot", once the user has hidden it from the top. */
export function InstallNote() {
  if (!inIosBrowser || !installHintHidden.value) return null;
  return <InstallText />;
}

function InstallText() {
  const any = visits.value.size > 0 || edits.value.size > 0;
  return (
    <>
      <p>{t('installHint')}</p>
      <p>{t('installHow')}</p>
      {any && <p>{t('installMove')}</p>}
    </>
  );
}

function hide() {
  installHintHidden.value = true;
  void saveSetting('installHintHidden', true);
}
