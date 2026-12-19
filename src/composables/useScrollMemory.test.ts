/** @vitest-environment happy-dom */
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, h, nextTick, useTemplateRef } from 'vue';
import { useScrollMemory } from './useScrollMemory';

enableAutoUnmount(afterEach);

function scrollerFor(key: string) {
  return defineComponent({
    setup() {
      useScrollMemory(key, useTemplateRef('scroller'));
      return () => h('div', { ref: 'scroller' }, [h('div')]);
    }
  });
}

async function scrollTo(element: Element, top: number) {
  element.scrollTop = top;
  element.dispatchEvent(new Event('scroll'));
  await nextTick();
}

describe('useScrollMemory', () => {
  it('restores the last position after a remount', async () => {
    const first = mount(scrollerFor('remount'));
    await nextTick();
    await scrollTo(first.element, 240);
    first.unmount();

    const second = mount(scrollerFor('remount'));
    await nextTick();

    expect(second.element.scrollTop).toBe(240);
  });

  it('starts at the top for an unseen key', async () => {
    const wrapper = mount(scrollerFor('unseen'));
    await nextTick();

    expect(wrapper.element.scrollTop).toBe(0);
  });
});
