<script setup lang="ts">
import { computed } from 'vue';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { LogStreamFilter } from '@/types/launcher';

const props = defineProps<{ short?: boolean }>();
const streamFilter = defineModel<LogStreamFilter>({ required: true });

const options = computed<Array<{ value: LogStreamFilter; label: string }>>(
  () => [
    { value: 'all', label: 'All' },
    { value: 'stdout', label: props.short ? 'Out' : 'Stdout' },
    { value: 'stderr', label: props.short ? 'Err' : 'Stderr' },
    { value: 'system', label: props.short ? 'Sys' : 'System' }
  ]
);

function select(value: unknown) {
  if (value) streamFilter.value = value as LogStreamFilter;
}
</script>

<template>
  <ToggleGroup
    type="single"
    :model-value="streamFilter"
    class="gap-1"
    @update:model-value="select"
  >
    <ToggleGroupItem
      v-for="option in options"
      :key="option.value"
      :value="option.value"
      size="sm"
      class="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground h-6 px-2 text-xs"
    >
      {{ option.label }}
    </ToggleGroupItem>
  </ToggleGroup>
</template>
