// The bottom sheet on a phone, as CSS scroll snap (decision 11 of docs/map-layout-plan.md): a
// transparent scroller below the search field holds a spacer as tall as itself, then the
// sheet. Scrolling it moves the sheet, and the browser drags, flings and snaps. The snap points
// are the spacer's top (closed), a marker in it (low), the sheet's top (full) and the end of the
// scroll. A sheet shorter than the screen stops at its own height, as Chromium snaps to no point
// beyond the end, and a taller one scrolls on freely.
//
// While the sheet is still, a clip cuts the scroller off at the sheet's top, so that the map
// above it takes the pointer. Safari on iOS doesn't scroll a scroller that takes no pointer
// events itself, even through a child that does, so `pointer-events: none` won't do. The clip
// goes while the sheet moves: from a touch, a wheel or any other scroll, until it settles.
// Otherwise it would hide the sheet rising above where it was.
//
// A mouse doesn't scroll by dragging, so a drag with one moves the sheet here, with snapping off
// on the way, and the browser snaps it once it's let go. A press on a control stays a click.
//
// A sheet that can be pulled, such as home, rests at its content's own height, where a snap
// point of its own is, and has room below its content to be dragged higher. Settling there
// calls onPull, which gives it more to show.

import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

/** The height the sheet goes to. 'full' is the content's own height, up to the screen's. */
export type SheetHeight = 'closed' | 'low' | 'full';

export interface SnapSheetProps {
  want: SheetHeight;
  /** What the sheet shows. Other content goes to the height asked for, as a new `want` does. */
  content: string;
  /** Called once the sheet has settled, with how much of the screen it covers. */
  onSettle: (visible: number) => void;
  /** Called when the user drags the sheet shut. */
  onClose: () => void;
  /** Makes the sheet pullable: called when the user drags it above its content's height. */
  onPull?: () => void;
  children: ComponentChildren;
}

/** How long scrolling must pause to count as settled, where scrollend is missing. */
const SETTLE_MS = 150;

/** How long the app's own move may take before it counts as settled where it is. */
const MOVE_MS = 1000;

/** How far the clip reaches above the sheet's top, for its shadow. */
const SHADOW = 12;

/** How far a mouse must move before its press is a drag rather than a click. */
const DRAG_START = 4;

/** What a mouse press works as it does elsewhere, rather than dragging the sheet. */
const PRESSABLE = 'a, button, input, select, textarea, label, summary, [contenteditable]';

/** How far above its content's height a pull must settle to count. */
const PULL = 24;

/** The height of the sheet's content, without the room it has to be pulled into. */
function contentHeight(sheet: HTMLElement): number {
  const last = sheet.lastElementChild as HTMLElement | null;
  return last ? last.offsetTop + last.offsetHeight - sheet.offsetTop : 0;
}

/** Clips the scroller to the sheet, or with `false`, lets all of it take the pointer. */
function clipToSheet(el: HTMLElement, on: boolean): void {
  const top = el.clientHeight - el.scrollTop - SHADOW;
  if (!on) el.style.clipPath = 'none';
  else if (el.scrollTop < 2) el.style.clipPath = 'inset(100% 0 0 0)';
  else el.style.clipPath = `inset(${Math.max(0, top)}px 0 0 0)`;
}

/** The map's element, which holds MapLibre's controls. */
function mapElement(): HTMLElement | null {
  return document.querySelector('.maplibregl-map');
}

/**
 * Sets how far MapLibre's controls ride up as the sheet moves. On the map's element, so that a
 * move restyles only the map, not the whole page, as it would on the root.
 */
function setSheetVisible(px: number): void {
  mapElement()?.style.setProperty('--sheet-visible', `${Math.round(px)}px`);
}

/** How long the app's own move of the sheet takes. */
const MOVE_DURATION_MS = 300;

/**
 * Scrolls to `top` over MOVE_DURATION_MS, easing out, or at once where the user prefers less
 * motion. Returns a function that stops it.
 */
function scrollTo(el: HTMLElement, top: number): () => void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.scrollTop = top;
    return () => {};
  }
  const from = el.scrollTop;
  const start = performance.now();
  let frame = requestAnimationFrame(function step(now) {
    const t = Math.min(1, (now - start) / MOVE_DURATION_MS);
    el.scrollTop = from + (top - from) * (1 - (1 - t) ** 3);
    if (t < 1) frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}

export function SnapSheet({ want, content, onSettle, onClose, onPull, children }: SnapSheetProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const low = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const wantRef = useRef(want);
  const first = useRef(true);
  // While the app moves the sheet: where to, and since when. It settles once there.
  const moving = useRef(false);
  // `user` marks a move that finishes the user's own drag, which counts as theirs.
  const goal = useRef({ near: 0, top: 0, since: 0, user: false });
  const stopMove = useRef(() => {});
  const callbacks = useRef({ onSettle, onClose, onPull });
  callbacks.current = { onSettle, onClose, onPull };
  const pullable = onPull !== undefined;
  const resizes = useRef<ResizeObserver>(undefined);

  // Goes to the height asked for. Snapping is off on the way, and comes back on once the scroll
  // settles there. A move waits a frame, for the new content: other components render it after
  // this one. The move is animated here rather than by a smooth scrollTo, which Chromium drops
  // after a tap and Safari can snap back to where it started.
  // biome-ignore lint/correctness/useExhaustiveDependencies: new content goes to its height.
  useLayoutEffect(() => {
    wantRef.current = want;
    const el = scroller.current;
    if (!el) return;
    const target = () => {
      if (want === 'closed') return 0;
      const point = want === 'low' ? low.current : sheet.current;
      const top = Math.min(point?.offsetTop ?? 0, el.scrollHeight - el.clientHeight);
      // A pullable sheet rests at its content's height, if that is lower.
      if (want !== 'low' || !callbacks.current.onPull || !sheet.current) return top;
      const rest = contentHeight(sheet.current);
      el.style.setProperty('--sheet-rest', `${rest}px`);
      return Math.min(top, rest);
    };
    if (first.current) {
      first.current = false;
      el.scrollTop = target();
      clipToSheet(el, true);
      setSheetVisible(Math.min(el.scrollTop, el.clientHeight));
      callbacks.current.onSettle(Math.min(el.scrollTop, el.clientHeight));
      return;
    }
    // Until the frame, the move has no goal yet.
    moving.current = true;
    goal.current = { near: Number.NaN, top: Number.NaN, since: Date.now(), user: false };
    const frame = requestAnimationFrame(() => {
      const top = target();
      // Already there: no scroll would settle and clip again.
      if (Math.abs(top - el.scrollTop) < 1) {
        moving.current = false;
        return;
      }
      // The move stops a pixel short, and the last pixel is a scroll with snapping back on.
      // Chromium then snaps to where the sheet is, rather than back to where it last snapped.
      const near = top + Math.sign(el.scrollTop - top);
      moving.current = true;
      goal.current = { near, top, since: Date.now(), user: false };
      clipToSheet(el, false);
      el.style.scrollSnapType = 'none';
      stopMove.current = scrollTo(el, near);
    });
    return () => {
      cancelAnimationFrame(frame);
      stopMove.current();
    };
  }, [want, content]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let touching = false;
    let frame = 0;
    const visible = () => Math.min(el.scrollTop, el.clientHeight);
    const settle = () => {
      if (touching) return;
      clearTimeout(timer);
      // A move of the app's own settles where it goes, unless it takes too long.
      const { near, top, since } = goal.current;
      const there = Math.abs(el.scrollTop - near) <= 0.5;
      if (moving.current && !there && Date.now() - since < MOVE_MS) {
        timer = setTimeout(settle, SETTLE_MS);
        return;
      }
      const ownMove = moving.current && !goal.current.user;
      if (moving.current) stopMove.current();
      // A closed sheet keeps snapping off until it opens: nothing can drag it, and Chromium
      // would snap it open again.
      if (wantRef.current !== 'closed') el.style.scrollSnapType = '';
      if (moving.current) {
        moving.current = false;
        if (!Number.isNaN(top)) el.scrollTop = top;
      }
      clipToSheet(el, true);
      const shown = visible();
      setSheetVisible(shown);
      // Dragged shut by the user, not closed by the app.
      if (shown < 2 && wantRef.current !== 'closed') callbacks.current.onClose();
      callbacks.current.onSettle(shown < 2 ? 0 : shown);
      // Pulled above its content by the user.
      const { onPull } = callbacks.current;
      if (onPull && !ownMove && sheet.current && shown > contentHeight(sheet.current) + PULL) {
        onPull();
      }
    };
    const unclip = () => {
      if (el.style.clipPath !== 'none') clipToSheet(el, false);
    };
    const onScroll = () => {
      unclip();
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          setSheetVisible(visible());
        });
      }
      clearTimeout(timer);
      timer = setTimeout(settle, SETTLE_MS);
    };
    // A wheel at the end of the scroll moves nothing, so it settles on its own.
    const onWheel = () => {
      unclip();
      clearTimeout(timer);
      timer = setTimeout(settle, SETTLE_MS);
    };
    const onTouchStart = () => {
      touching = true;
      // The user takes over.
      stopMove.current();
      moving.current = false;
      unclip();
    };
    const onTouchEnd = (event: TouchEvent) => {
      touching = event.touches.length > 0;
      clearTimeout(timer);
      timer = setTimeout(settle, SETTLE_MS);
    };
    // A drag with a mouse: where it started, and whether it has moved far enough to count.
    let drag: { id: number; y: number; top: number; moved: boolean } | undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      if (event.target instanceof Element && event.target.closest(PRESSABLE)) return;
      drag = { id: event.pointerId, y: event.clientY, top: el.scrollTop, moved: false };
      // At once: above the sheet's top, the clip lets the map take the pointer.
      el.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dy = event.clientY - drag.y;
      if (!drag.moved) {
        if (Math.abs(dy) < DRAG_START) return;
        drag.moved = true;
        onTouchStart();
        el.classList.add('dragging');
        el.style.scrollSnapType = 'none';
        getSelection()?.removeAllRanges();
      }
      el.scrollTop = drag.top - dy;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      const { moved } = drag;
      drag = undefined;
      if (!moved) return;
      el.classList.remove('dragging');
      touching = false;
      // To the nearest height, as the app moves the sheet: snapping back on would take it to
      // where it last snapped. Above the sheet's top, a tall sheet scrolls freely.
      const max = el.scrollHeight - el.clientHeight;
      const points = [...el.querySelectorAll<HTMLElement>('.snap-point'), sheet.current]
        .map((point) => Math.min(point?.offsetTop ?? 0, max))
        .concat(max);
      const top = el.scrollTop;
      const free = top >= Math.min(sheet.current?.offsetTop ?? 0, max);
      const to = free
        ? top
        : points.reduce((a, b) => (Math.abs(b - top) < Math.abs(a - top) ? b : a));
      clearTimeout(timer);
      if (Math.abs(to - top) < 1) {
        if (wantRef.current !== 'closed') el.style.scrollSnapType = '';
        timer = setTimeout(settle, SETTLE_MS);
      } else {
        const near = to + Math.sign(top - to);
        moving.current = true;
        goal.current = { near, top: to, since: Date.now(), user: true };
        stopMove.current = scrollTo(el, near);
      }
      // The press that ends a drag clicks nothing. Its click, if any, comes in this task.
      const swallow = (click: MouseEvent) => click.stopPropagation();
      el.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => el.removeEventListener('click', swallow, { capture: true }));
    };
    // Where a pullable sheet rests: its content's height.
    const markRest = () => {
      if (sheet.current) el.style.setProperty('--sheet-rest', `${contentHeight(sheet.current)}px`);
    };
    // A new size of the screen or of the sheet moves the sheet's top.
    const observer = new ResizeObserver(() => {
      markRest();
      if (touching || moving.current) return;
      clipToSheet(el, true);
      setSheetVisible(visible());
      callbacks.current.onSettle(visible());
    });
    observer.observe(el);
    if (sheet.current) observer.observe(sheet.current);
    resizes.current = observer;
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: true });
    el.addEventListener('scrollend', settle);
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      observer.disconnect();
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scrollend', settle);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  // The content too, whose height a pullable sheet doesn't follow. It may be new after a render.
  useEffect(() => {
    const observer = resizes.current;
    if (!observer || !sheet.current) return;
    const children = [...sheet.current.children];
    for (const child of children) observer.observe(child);
    return () => {
      for (const child of children) observer.unobserve(child);
    };
  });

  return (
    <div ref={scroller} class="snap-scroller">
      <div class="snap-space">
        <div class="snap-point" />
        <div ref={low} class="snap-point snap-low" />
        {pullable && <div class="snap-point snap-rest" />}
      </div>
      <section ref={sheet} class={pullable ? 'sheet pullable' : 'sheet'}>
        <div class="sheet-handle" />
        {children}
      </section>
      {/* A sheet shorter than the screen stops at its own height: the end of the scroll. */}
      <div class="snap-end" />
    </div>
  );
}
