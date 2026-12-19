<script setup lang="ts">
import { ImagePlus, Loader2, Trash2, Upload } from '@lucide/vue';
import type { HTMLAttributes } from 'vue';
import { Button } from '@/components/ui/button';

defineProps<{
  hasImage: boolean;
  uploading: boolean;
  dragging: boolean;
  emptyLabel: string;
  previewClass?: HTMLAttributes['class'];
}>();
defineEmits<{ browse: []; clear: [] }>();
</script>

<template>
  <div
    v-if="hasImage"
    class="border-border bg-muted/20 relative flex flex-col items-center justify-center overflow-hidden rounded-xl border p-2"
    :class="[
      previewClass,
      dragging && 'border-primary bg-primary/10 ring-primary/30 ring-2'
    ]"
  >
    <slot />

    <div
      class="bg-background/80 absolute top-3 right-3 flex items-center gap-1.5 rounded-lg border p-1 shadow-sm backdrop-blur-xs"
    >
      <slot name="actions" />
      <Button
        type="button"
        size="sm"
        variant="ghost"
        class="h-7 px-2 text-xs"
        title="Replace Image"
        @click="$emit('browse')"
      >
        <Upload class="mr-1 h-3.5 w-3.5" />
        Replace
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        class="hover:text-destructive hover:bg-destructive/10 h-7 px-2 text-xs"
        title="Remove Image"
        @click="$emit('clear')"
      >
        <Trash2 class="h-3.5 w-3.5" />
      </Button>
    </div>

    <div
      v-if="uploading"
      class="bg-background/80 absolute inset-0 flex flex-col items-center justify-center gap-2 backdrop-blur-xs"
    >
      <Loader2 class="text-primary h-6 w-6 animate-spin" />
      <span class="text-xs font-medium">Uploading image...</span>
    </div>
  </div>

  <div
    v-else
    class="border-border hover:border-primary/60 hover:bg-muted/30 bg-muted/10 relative flex h-96 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed p-6 text-center transition-all"
    :class="dragging && 'border-primary bg-primary/10 ring-primary/30 ring-2'"
    @click="$emit('browse')"
  >
    <div
      v-if="uploading"
      class="flex flex-col items-center justify-center gap-2"
    >
      <Loader2 class="text-primary h-8 w-8 animate-spin" />
      <span class="text-muted-foreground text-xs font-medium">
        Uploading image...
      </span>
    </div>
    <div v-else class="flex flex-col items-center justify-center gap-2.5">
      <div
        class="bg-muted text-muted-foreground flex h-10 w-10 items-center justify-center rounded-full"
      >
        <ImagePlus class="h-5 w-5" />
      </div>
      <div class="flex flex-col gap-0.5">
        <span class="text-xs font-semibold">{{ emptyLabel }}</span>
        <span class="text-muted-foreground text-xs">
          Supports PNG, JPEG, and WebP
        </span>
      </div>
    </div>
  </div>
</template>
