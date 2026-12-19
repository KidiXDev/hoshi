import { useVirtualizer } from '@tanstack/vue-virtual';
import { computed, watch, type Ref } from 'vue';

const CARD_ASPECT_RATIO = 4 / 3;
const MIN_CARD_WIDTH = 80;

export interface VirtualGridOptions {
  gridWidth: Ref<number>;
  scrollElement: () => HTMLElement | null;
  itemCount: () => number;
  minColumns: number;
  columnBreakpoints: number[];
  gap: number;
  footerHeight?: number;
  overscan?: number;
  enabled?: () => boolean;
  initialOffset?: () => number;
}

export function useVirtualGrid(options: VirtualGridOptions) {
  const { gridWidth, gap, footerHeight = 0 } = options;

  const columns = computed(
    () =>
      options.minColumns +
      options.columnBreakpoints.filter((width) => gridWidth.value >= width)
        .length
  );
  const rowHeight = computed(() => {
    const cardWidth = Math.max(
      MIN_CARD_WIDTH,
      (gridWidth.value - gap * (columns.value - 1)) / columns.value
    );
    return cardWidth * CARD_ASPECT_RATIO + footerHeight + gap;
  });
  const totalRows = computed(() =>
    Math.ceil(options.itemCount() / columns.value)
  );

  const rowVirtualizer = useVirtualizer(
    computed(() => ({
      count: totalRows.value,
      enabled: options.enabled?.() ?? true,
      getScrollElement: options.scrollElement,
      initialOffset: options.initialOffset,
      estimateSize: () => rowHeight.value,
      overscan: options.overscan ?? 2
    }))
  );
  const virtualRows = computed(() => rowVirtualizer.value.getVirtualItems());
  const totalVirtualHeight = computed(() =>
    rowVirtualizer.value.getTotalSize()
  );
  // estimateSize changes don't invalidate cached row sizes.
  watch(rowHeight, () => rowVirtualizer.value.measure());

  function isNearEnd() {
    const lastRow = virtualRows.value.at(-1);
    return Boolean(lastRow && lastRow.index >= totalRows.value - 2);
  }

  return {
    columns,
    rowVirtualizer,
    virtualRows,
    totalVirtualHeight,
    isNearEnd
  };
}
