<script setup lang="ts">
import { AlertCircle, Loader2, RefreshCw } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import type { ImageBatchItem } from '@/types/imageBatch';

defineProps<{
  item: ImageBatchItem;
  processingLabel: string;
  detail: string;
  errorFallback: string;
}>();
defineEmits<{ retry: [] }>();
</script>

<template>
  <div
    v-if="item.status === 'uploading' || item.status === 'queued'"
    class="bg-background/75 absolute inset-0 flex flex-col items-center justify-center gap-3 backdrop-blur-xs"
  >
    <div
      class="border-primary/30 bg-primary/10 flex h-14 w-14 items-center justify-center rounded-2xl border shadow-lg"
    >
      <Loader2 class="text-primary h-7 w-7 animate-spin" />
    </div>
    <div class="text-center">
      <p class="text-sm font-bold">
        {{
          item.status === 'uploading' ? 'Uploading image...' : processingLabel
        }}
      </p>
      <p class="text-muted-foreground font-mono text-xs">{{ detail }}</p>
    </div>
  </div>

  <div
    v-if="item.status === 'error'"
    class="border-destructive/40 bg-destructive/10 text-destructive absolute right-4 bottom-4 left-4 flex items-center justify-between rounded-lg border p-3 text-xs"
  >
    <div class="flex items-center gap-2">
      <AlertCircle class="h-4 w-4 shrink-0" />
      <span>{{ item.error || errorFallback }}</span>
    </div>
    <Button
      size="sm"
      variant="outline"
      class="border-destructive/40 h-7 text-xs"
      @click="$emit('retry')"
    >
      <RefreshCw class="mr-1 h-3 w-3" />
      Retry
    </Button>
  </div>
</template>
