import { nextTick, onDeactivated, onUnmounted, ref, useTemplateRef } from 'vue';
import { useVirtualGrid, type VirtualGridOptions } from './useVirtualGrid';

type VirtualCardGridOptions = Omit<
  VirtualGridOptions,
  'gridWidth' | 'scrollElement' | 'enabled' | 'initialOffset'
> & { widthInset?: number };

export function useVirtualCardGrid(options: VirtualCardGridOptions) {
  const { widthInset = 0 } = options;
  const scrollViewport = useTemplateRef<HTMLElement>('gridViewport');
  const gridWidth = ref(1200);
  const isViewActive = ref(true);
  let savedScrollTop = 0;
  let resizeObserver: ResizeObserver | undefined;

  const {
    columns,
    rowVirtualizer,
    virtualRows,
    totalVirtualHeight,
    isNearEnd
  } = useVirtualGrid({
    overscan: 3,
    ...options,
    gridWidth,
    scrollElement: () => scrollViewport.value,
    enabled: () => isViewActive.value,
    initialOffset: () => savedScrollTop
  });

  function rememberScroll(event: Event) {
    savedScrollTop = (event.target as HTMLElement).scrollTop;
  }

  function scrollToTop() {
    savedScrollTop = 0;
    scrollViewport.value?.scrollTo({ top: 0 });
  }

  async function activate() {
    isViewActive.value = true;
    resizeObserver ??= new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) {
        gridWidth.value = entry.contentRect.width - widthInset;
      }
    });
    if (scrollViewport.value) resizeObserver.observe(scrollViewport.value);
    await nextTick();
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
    rowVirtualizer.value.measure();
    rowVirtualizer.value.scrollToOffset(savedScrollTop);
    if (scrollViewport.value && savedScrollTop > 0) {
      scrollViewport.value.scrollTop = savedScrollTop;
    }
    scrollViewport.value?.dispatchEvent(new Event('scroll'));
  }

  function deactivate() {
    isViewActive.value = false;
    resizeObserver?.disconnect();
  }

  onDeactivated(deactivate);
  onUnmounted(deactivate);

  return {
    isViewActive,
    columns,
    virtualRows,
    totalVirtualHeight,
    rememberScroll,
    scrollToTop,
    isNearEnd,
    activate
  };
}
