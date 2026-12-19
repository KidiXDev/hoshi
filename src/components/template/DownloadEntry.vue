<script setup lang="ts">
import { isVideoMedia } from '@/services/civitai';
import type { DownloadRecord } from '@/services/downloadManager';

defineProps<{ item: DownloadRecord; dimmed?: boolean }>();
</script>

<template>
  <div class="flex gap-3 px-4 py-3">
    <div
      class="bg-muted relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md"
      :class="{ 'opacity-60': dimmed }"
    >
      <video
        v-if="item.previewUrl && isVideoMedia({ url: item.previewUrl })"
        :src="item.previewUrl"
        autoplay
        loop
        muted
        playsinline
        class="pointer-events-none h-full w-full object-cover"
      />
      <img
        v-else-if="item.previewUrl"
        :src="item.previewUrl"
        :alt="item.name"
        class="h-full w-full object-cover"
      />
      <slot v-else name="fallback" />
    </div>

    <div class="min-w-0 flex-1">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <p class="truncate text-xs font-semibold" :title="item.name">
            {{ item.name }}
          </p>
          <p class="text-muted-foreground truncate text-xs">
            {{ item.modelType }} · {{ item.baseModel }}
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <slot name="actions" />
        </div>
      </div>
      <slot />
    </div>
  </div>
</template>
