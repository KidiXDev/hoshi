<script setup lang="ts">
import { SelectContent, SelectGroup } from '@/components/ui/select';
import { useOverlayLayer } from '@/composables/useOverlayLayer';

const open = defineModel<boolean>('open', { required: true });
const { style } = useOverlayLayer(open);
</script>

<template>
  <Teleport defer to="#app-content">
    <div
      v-if="open"
      class="absolute inset-0 z-50"
      :style="style"
      @pointerdown.prevent.stop="open = false"
      @wheel.prevent.stop
    />
  </Teleport>
  <SelectContent class="z-50" :style="style">
    <SelectGroup class="max-h-40 overflow-y-auto">
      <slot />
    </SelectGroup>
  </SelectContent>
</template>
