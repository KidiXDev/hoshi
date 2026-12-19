<script setup lang="ts">
import { Check, Copy, Download, RefreshCw } from '@lucide/vue';
import ImageLightboxModal from '@/components/common/ImageLightboxModal.vue';
import NoticeBanner from '@/components/layout/NoticeBanner.vue';
import { Button } from '@/components/ui/button';
import { useComfyStore } from '@/stores/comfyStore';
import type { ImageBatchItem } from '@/types/imageBatch';

withDefaults(
  defineProps<{
    item?: ImageBatchItem;
    copied: boolean;
    offlineTask: string;
  }>(),
  { item: undefined }
);
const lightboxOpen = defineModel<boolean>('lightboxOpen', { required: true });
defineEmits<{ copy: [url: string]; download: [] }>();
const comfyStore = useComfyStore();
</script>

<template>
  <NoticeBanner v-if="!comfyStore.isConnected" class="mx-3 mb-2 shadow-sm">
    <span>
      ComfyUI server is offline. Start the server from the launcher or titlebar
      to {{ offlineTask }}.
    </span>
    <template #actions>
      <Button
        size="sm"
        variant="outline"
        class="h-6.5 border-amber-500/40 text-xs text-amber-300 hover:bg-amber-500/20"
        @click="comfyStore.fetchDiscovery()"
      >
        <RefreshCw class="mr-1 h-3 w-3" />
        Reconnect
      </Button>
    </template>
  </NoticeBanner>

  <ImageLightboxModal
    v-model:open="lightboxOpen"
    :src="item?.resultUrl || item?.previewUrl"
    :title="item?.file.name"
  >
    <template v-if="item?.resultUrl" #actions>
      <Button
        size="iconSm"
        variant="ghost"
        class="h-8 w-8 text-white/80 hover:bg-white/10 hover:text-white"
        title="Copy Image"
        @click="$emit('copy', item.resultUrl)"
      >
        <Check v-if="copied" class="h-4 w-4 text-emerald-400" />
        <Copy v-else class="h-4 w-4" />
      </Button>
      <Button
        size="iconSm"
        variant="ghost"
        class="h-8 w-8 text-white/80 hover:bg-white/10 hover:text-white"
        title="Download PNG"
        @click="$emit('download')"
      >
        <Download class="h-4 w-4" />
      </Button>
    </template>
  </ImageLightboxModal>
</template>
