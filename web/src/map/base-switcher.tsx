import { t } from '../i18n';
import { base } from '../state';
import { saveSetting } from '../store/local';
import type { Base } from './style';

const BASES: Base[] = ['map', 'aerial'];

/** Chooses between the map and the aerial imagery. */
export function BaseSwitcher() {
  return (
    <fieldset class="base-switcher">
      <legend class="visually-hidden">{t('base')}</legend>
      {BASES.map((value) => (
        <label key={value}>
          <input
            type="radio"
            name="base"
            value={value}
            checked={base.value === value}
            onChange={() => {
              base.value = value;
              void saveSetting('base', value);
            }}
          />
          {t(`base.${value}`)}
        </label>
      ))}
    </fieldset>
  );
}
