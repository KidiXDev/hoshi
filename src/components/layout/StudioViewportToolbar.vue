<script setup lang="ts">
import { Check, Copy, Download, Maximize2 } from '@lucide/vue';
import ImageComparisonModes from '@/components/common/ImageComparisonModes.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@/components/ui/tooltip';
import type { ImageBatchItem, ImageComparisonMode } from '@/types/imageBatch';

withDefaults(
  defineProps<{
    item?: ImageBatchItem;
    copied: boolean;
    copyLabel: string;
    downloadLabel: string;
    completedLabel?: string;
  }>(),
  { item: undefined, completedLabel: 'Completed' }
);
const viewMode = defineModel<ImageComparisonMode>('viewMode', {
  required: true
});
defineEmits<{ copy: [url: string]; download: []; fullscreen: [] }>();
</script>

<template>
  <div
    class="border-border bg-card/90 flex h-10 shrink-0 items-center justify-between border-b px-3 backdrop-blur-xs"
  >
    <div class="flex items-center gap-2">
      <div v-if="item" class="flex items-center gap-2">
        <span class="max-w-44 truncate text-xs font-semibold">
          {{ item.file.name }}
        </span>
        <Badge
          v-if="item.status === 'done'"
          variant="outline"
          class="border-emerald-500/30 bg-emerald-500/10 font-mono text-xs text-emerald-400"
        >
          {{ completedLabel }}
        </Badge>
      </div>

      <template v-if="item?.resultUrl">
        <div class="bg-border h-3.5 w-px" />
        <ImageComparisonModes v-model="viewMode" />
      </template>
    </div>

    <div v-if="item" class="flex items-center gap-1">
      <template v-if="item.resultUrl">
        <Tooltip>
          <TooltipTrigger as-child>
            <Button
              variant="ghost"
              size="iconSm"
              class="h-7 w-7"
              @click="$emit('copy', item.resultUrl)"
            >
              <Check v-if="copied" class="h-3.5 w-3.5 text-emerald-400" />
              <Copy v-else class="h-3.5 w-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{{ copyLabel }}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger as-child>
            <Button
              variant="ghost"
              size="iconSm"
              class="h-7 w-7"
              @click="$emit('download')"
            >
              <Download class="h-3.5 w-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{{ downloadLabel }}</TooltipContent>
        </Tooltip>
      </template>

      <Tooltip>
        <TooltipTrigger as-child>
          <Button
            variant="ghost"
            size="iconSm"
            class="h-7 w-7"
            @click="$emit('fullscreen')"
          >
            <Maximize2 class="h-3.5 w-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Fullscreen Lightbox Inspector</TooltipContent>
      </Tooltip>
    </div>
  </div>
</template>
