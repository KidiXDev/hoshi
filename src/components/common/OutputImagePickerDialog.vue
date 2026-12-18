<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useElementSize } from '@vueuse/core';
import { useVirtualizer } from '@tanstack/vue-virtual';
import { FolderOpen, Images, Loader2 } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import {
  localImageUrl,
  refreshOutputImages,
  type OutputImage
} from '@/services/imageGallery';
import { useLauncherStore } from '@/stores/launcherStore';

const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ select: [image: OutputImage]; browse: [] }>();

const launcherStore = useLauncherStore();
const images = ref<OutputImage[]>([]);
const isLoading = ref(false);
const errorMessage = ref('');

async function loadImages() {
  errorMessage.value = '';
  if (!launcherStore.hasComfyDirectory) {
    images.value = [];
    return;
  }
  isLoading.value = true;
  try {
    const result = await refreshOutputImages(
      launcherStore.config.workingDir,
      launcherStore.launchArgs
    );
    images.value = result.sort((a, b) => b.modifiedMs - a.modifiedMs);
  } catch (err) {
    errorMessage.value = String(err);
  } finally {
    isLoading.value = false;
  }
}

watch(open, (isOpen) => {
  if (isOpen) void loadImages();
});

// Virtualized grid of 3:4 thumbnails
const GRID_GAP = 12;
const CARD_ASPECT_RATIO = 4 / 3;
const scrollViewport = ref<HTMLElement | null>(null);
const gridEl = ref<HTMLElement | null>(null);
const { width: gridWidth } = useElementSize(gridEl);
const columns = computed(() => {
  if (gridWidth.value < 640) return 3;
  if (gridWidth.value < 900) return 4;
  if (gridWidth.value < 1200) return 5;
  return 6;
});
const rowHeight = computed(() => {
  const cardWidth =
    (gridWidth.value - GRID_GAP * (columns.value - 1)) / columns.value;
  return cardWidth * CARD_ASPECT_RATIO + GRID_GAP;
});
const rowVirtualizer = useVirtualizer(
  computed(() => ({
    count: Math.ceil(images.value.length / columns.value),
    getScrollElement: () => scrollViewport.value,
    estimateSize: () => rowHeight.value,
    overscan: 2
  }))
);
const virtualRows = computed(() => rowVirtualizer.value.getVirtualItems());
const totalVirtualHeight = computed(() => rowVirtualizer.value.getTotalSize());
watch(rowHeight, () => rowVirtualizer.value.measure());

function selectImage(image: OutputImage) {
  emit('select', image);
  open.value = false;
}

function browseFiles() {
  open.value = false;
  emit('browse');
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent
      class="border-border bg-card flex h-[85vh] w-full max-w-6xl min-w-[70vw] flex-col gap-0 overflow-hidden p-0 shadow-2xl"
    >
      <DialogHeader
        class="border-border bg-background/50 flex shrink-0 flex-row items-center justify-between border-b px-5 py-3.5"
      >
        <DialogTitle
          class="text-foreground flex items-center gap-2 text-sm font-bold"
        >
          <Images class="text-primary h-4 w-4" />
          Choose Image
          <span
            v-if="images.length"
            class="text-muted-foreground font-mono text-xs font-normal"
          >
            {{ images.length }}
          </span>
        </DialogTitle>
        <div class="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            class="h-7.5 gap-1.5 px-2.5 text-xs"
            @click="browseFiles"
          >
            <FolderOpen class="h-3.5 w-3.5" />
            Browse Files
          </Button>
          <DialogCloseButton class="h-7.5 w-7.5" />
        </div>
      </DialogHeader>

      <div
        ref="scrollViewport"
        class="min-h-0 flex-1 overflow-y-auto px-5 py-4"
      >
        <div
          v-if="isLoading && images.length === 0"
          class="flex h-64 items-center justify-center"
        >
          <Loader2 class="text-primary h-6 w-6 animate-spin" />
        </div>

        <div
          v-else-if="errorMessage"
          class="flex h-64 items-center justify-center text-xs text-rose-400"
        >
          {{ errorMessage }}
        </div>

        <div
          v-else-if="images.length === 0"
          class="text-muted-foreground flex h-64 items-center justify-center text-xs"
        >
          No output images
        </div>

        <div
          v-else
          ref="gridEl"
          class="relative w-full"
          :style="{ height: `${totalVirtualHeight}px` }"
        >
          <div
            v-for="virtualRow in virtualRows"
            :key="virtualRow.index"
            class="absolute top-0 left-0 grid w-full gap-3"
            :style="{
              height: `${virtualRow.size - GRID_GAP}px`,
              transform: `translateY(${virtualRow.start}px)`,
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`
            }"
          >
            <button
              v-for="image in images.slice(
                virtualRow.index * columns,
                (virtualRow.index + 1) * columns
              )"
              :key="image.localId"
              type="button"
              :title="image.filename"
              class="border-border/70 bg-muted/50 hover:border-primary focus-visible:ring-primary relative cursor-pointer overflow-hidden rounded-xl border transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
              @click="selectImage(image)"
            >
              <img
                :src="localImageUrl(image.localId, true)"
                :alt="image.filename"
                loading="lazy"
                decoding="async"
                draggable="false"
                class="h-full w-full object-cover"
              />
            </button>
          </div>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>
