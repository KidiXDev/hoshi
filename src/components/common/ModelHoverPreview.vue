<script lang="ts">
const PREVIEW_WIDTH = 180;
const PREVIEW_HEIGHT = 240;
const PREVIEW_OFFSET = 8;

export interface HoverPreview {
  name: string;
  url: string;
  x: number;
  y: number;
}

export function anchorHoverPreview(
  name: string,
  url: string,
  event: PointerEvent
): HoverPreview {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const fitsRight =
    rect.right + PREVIEW_OFFSET + PREVIEW_WIDTH <= window.innerWidth;
  return {
    name,
    url,
    x: fitsRight
      ? rect.right + PREVIEW_OFFSET
      : rect.left - PREVIEW_OFFSET - PREVIEW_WIDTH,
    y: Math.min(rect.top, window.innerHeight - PREVIEW_HEIGHT - PREVIEW_OFFSET)
  };
}
</script>

<script setup lang="ts">
defineProps<{ preview: HoverPreview | null }>();
defineEmits<{ error: [preview: HoverPreview] }>();
</script>

<template>
  <Teleport defer to="#app-content">
    <div
      v-if="preview"
      class="border-border bg-popover pointer-events-none fixed z-60 overflow-hidden rounded-md border shadow-lg"
      :style="{
        left: `${preview.x}px`,
        top: `${preview.y}px`,
        width: `${PREVIEW_WIDTH}px`,
        height: `${PREVIEW_HEIGHT}px`
      }"
    >
      <img
        :key="preview.name"
        :src="preview.url"
        :alt="preview.name"
        decoding="async"
        class="h-full w-full object-cover"
        @error="$emit('error', preview)"
      />
    </div>
  </Teleport>
</template>
