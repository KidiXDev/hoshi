<script setup lang="ts">
import { ChevronsUpDown, LayoutGrid } from '@lucide/vue';
import { ref, watch, type HTMLAttributes } from 'vue';
import { Button } from '@/components/ui/button';
import {
  Combobox,
  ComboboxAnchor,
  ComboboxTrigger,
  ComboboxInput,
  ComboboxList,
  ComboboxGroup,
  ComboboxItem,
  ComboboxEmpty
} from '@/components/ui/combobox';
import { cn } from '@/lib/utils';
import type { ModelPreviewCategory } from '../../services/comfyApi';
import { useComfyStore } from '../../stores/comfyStore';
import ModelGridSelectorDialog from './ModelGridSelectorDialog.vue';
import ModelHoverPreview, {
  anchorHoverPreview,
  type HoverPreview
} from './ModelHoverPreview.vue';

const model = defineModel<string>({ default: '' });
const props = withDefaults(
  defineProps<{
    options: string[];
    placeholder?: string;
    disabled?: boolean;
    class?: HTMLAttributes['class'];
    /** Model folder category — enables hover previews + grid browse button. */
    previewCategory?: ModelPreviewCategory;
    gridTitle?: string;
  }>(),
  { placeholder: 'Select...' }
);

const comfyStore = useComfyStore();
const isGridOpen = ref(false);
const isOpen = ref(false);
const hovered = ref<HoverPreview | null>(null);
watch(isOpen, (open) => !open && hidePreview());
const failedPreviewUrls = ref(new Set<string>());

// Items linger through the close animation; ignore hovers once the list is closing.
function showPreview(name: string, event: PointerEvent) {
  hidePreview();
  if (!isOpen.value || !props.previewCategory) return;
  const url = comfyStore.modelPreviewUrl(props.previewCategory, name);
  if (failedPreviewUrls.value.has(url)) return;
  hovered.value = anchorHoverPreview(name, url, event);
}

function hidePreview() {
  hovered.value = null;
}
</script>

<template>
  <div
    :class="cn('flex w-full min-w-0 flex-1 items-center gap-1.5', $props.class)"
  >
    <Combobox
      v-model="model"
      v-model:open="isOpen"
      :disabled="disabled"
      class="w-full min-w-0 flex-1"
    >
      <ComboboxAnchor class="w-full">
        <ComboboxTrigger class="w-full" as-child>
          <Button
            variant="outline"
            :disabled="disabled"
            class="w-full justify-between font-mono text-xs"
            :aria-label="placeholder"
          >
            <span class="truncate">{{ model || placeholder }}</span>
            <ChevronsUpDown class="ml-2 size-3.5 shrink-0 opacity-50" />
          </Button>
        </ComboboxTrigger>
      </ComboboxAnchor>
      <ComboboxList class="w-(--reka-combobox-trigger-width)">
        <ComboboxInput placeholder="Search..." :display-value="() => ''" />
        <ComboboxEmpty class="p-2 text-xs">No matches</ComboboxEmpty>
        <ComboboxGroup
          class="max-h-40 overflow-y-auto"
          @pointerleave="hidePreview"
        >
          <ComboboxItem
            v-for="option in options"
            :key="option"
            :value="option"
            class="font-mono text-xs"
            @pointerenter="showPreview(option, $event)"
            >{{ option }}</ComboboxItem
          >
        </ComboboxGroup>
      </ComboboxList>
    </Combobox>

    <template v-if="previewCategory">
      <Button
        type="button"
        size="icon"
        variant="outline"
        :disabled="disabled"
        title="Browse in grid view"
        class="border-border bg-secondary text-foreground hover:bg-accent h-8 w-8 shrink-0"
        @click="isGridOpen = true"
      >
        <LayoutGrid class="h-3.5 w-3.5" />
      </Button>

      <ModelGridSelectorDialog
        v-model:open="isGridOpen"
        :title="gridTitle ?? placeholder"
        :category="previewCategory"
        :models="options"
        :selected-model="model"
        @select="(m) => (model = m)"
      />

      <ModelHoverPreview
        :preview="hovered"
        @error="
          (preview) => {
            failedPreviewUrls.add(preview.url);
            hidePreview();
          }
        "
      />
    </template>
  </div>
</template>
