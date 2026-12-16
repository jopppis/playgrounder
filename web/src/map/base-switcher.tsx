// The layers button on the map, with a menu of the two base maps (board 7 of the map layout
// plan). Each choice has a thumbnail of the same block in Kallio, Helsinki: the vector map as
// an image of our own, in the theme's colours, and the aerial imagery as Esri's own tile of it,
// which isn't ours to store. Choosing with a pointer closes the menu. The arrow keys move
// between the choices and leave it open. Escape, a click outside or Tab out closes it.

import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { Icon } from '../icon';
import { Check, Stack } from '../icons';
import { base } from '../state';
import { saveSetting } from '../store/local';
// Files of their own, cached for offline use, rather than inlined into the JS.
import mapDark from './base-map-dark.webp?no-inline';
import mapLight from './base-map-light.webp?no-inline';
import type { Base } from './style';

const BASES: Base[] = ['map', 'aerial'];

/** Esri World Imagery's tile 15/18655/9482, the block the map thumbnail shows. */
const AERIAL_TILE =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/15/9482/18655';

export function BaseSwitcher() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const titleId = useId();
  // Whether the last choice came from the keyboard, whose arrow keys leave the menu open.
  const keyed = useRef(false);

  useEffect(() => {
    if (!open) return;
    // Before the panels' own Escape.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      toggle.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, [open]);

  return (
    <div
      ref={root}
      class="base-switcher"
      onFocusOut={(event) => {
        // A click on a label moves the focus to nothing, which isn't leaving.
        const to = event.relatedTarget as Node | null;
        if (to && !root.current?.contains(to)) setOpen(false);
      }}
    >
      <button
        ref={toggle}
        type="button"
        class="layers-button"
        aria-label={t('base')}
        title={t('base')}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
      >
        <Icon icon={Stack} size={22} />
      </button>
      {/* Only while open, so that the aerial thumbnail loads only when it shows. */}
      {open && (
        <div id={menuId} class="base-menu">
          <h2 id={titleId}>{t('base')}</h2>
          <div
            role="radiogroup"
            aria-labelledby={titleId}
            onKeyDown={() => {
              keyed.current = true;
            }}
            onPointerDown={() => {
              keyed.current = false;
            }}
          >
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
                    if (!keyed.current) setOpen(false);
                  }}
                />
                <Thumbnail base={value} />
                <span class="base-name">{t(`base.${value}`)}</span>
                {base.value === value && <Icon icon={Check} size={20} />}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Thumbnail({ base }: { base: Base }) {
  if (base === 'aerial') {
    return <img class="base-thumb" src={AERIAL_TILE} alt="" width={56} height={56} />;
  }
  return (
    <picture>
      <source srcset={mapDark} media="(prefers-color-scheme: dark)" />
      <img class="base-thumb" src={mapLight} alt="" width={56} height={56} />
    </picture>
  );
}
