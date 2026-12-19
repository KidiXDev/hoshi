import { useEventListener } from '@vueuse/core';
import {
  nextTick,
  onActivated,
  onScopeDispose,
  toValue,
  watch,
  type MaybeRefOrGetter
} from 'vue';

const scrollPositions = new Map<string, number>();
const USER_SCROLL_EVENTS = ['wheel', 'pointerdown', 'keydown', 'touchstart'];

export function useScrollMemory(
  key: MaybeRefOrGetter<string>,
  element: MaybeRefOrGetter<HTMLElement | null | undefined>,
  ready: MaybeRefOrGetter<boolean> = true
) {
  let pendingTop: number | undefined;
  const contentObserver = new ResizeObserver(applyPending);

  function stopPending() {
    pendingTop = undefined;
    contentObserver.disconnect();
  }

  function applyPending() {
    const target = toValue(element);
    if (!target || pendingTop === undefined) return;
    target.scrollTop = pendingTop;
    if (Math.abs(target.scrollTop - pendingTop) <= 1) stopPending();
  }

  function restore() {
    const target = toValue(element);
    if (!target || !toValue(ready)) return;
    stopPending();
    pendingTop = scrollPositions.get(toValue(key)) ?? 0;
    for (const child of target.children) contentObserver.observe(child);
    applyPending();
  }

  useEventListener(element, USER_SCROLL_EVENTS, stopPending, {
    passive: true
  });
  useEventListener(
    element,
    'scroll',
    (event: Event) => {
      if (toValue(ready) && pendingTop === undefined)
        scrollPositions.set(
          toValue(key),
          (event.target as HTMLElement).scrollTop
        );
    },
    { passive: true }
  );

  watch(() => [toValue(key), toValue(element), toValue(ready)], restore, {
    flush: 'post',
    immediate: true
  });
  onActivated(() => nextTick(restore));
  onScopeDispose(stopPending);
}
