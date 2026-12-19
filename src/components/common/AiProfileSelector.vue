<script setup lang="ts">
import { shallowRef } from 'vue';
import { UserCog } from '@lucide/vue';
import {
  Select,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import CompactSelectMenu from '@/components/common/CompactSelectMenu.vue';
import { useAiStore } from '@/stores/aiStore';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    compact?: boolean;
    disabled?: boolean;
    inheritLabel?: string;
  }>(),
  { compact: false, disabled: false, inheritLabel: undefined }
);
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const INHERIT_VALUE = '__inherit__';
const aiStore = useAiStore();
const menuOpen = shallowRef(false);

function select(value: unknown) {
  if (typeof value !== 'string') return;
  emit('update:modelValue', value === INHERIT_VALUE ? '' : value);
}
</script>

<template>
  <Select
    :model-value="props.modelValue || (inheritLabel ? INHERIT_VALUE : '')"
    v-model:open="menuOpen"
    :disabled="disabled"
    @update:model-value="select"
  >
    <SelectTrigger
      size="sm"
      class="bg-background/50 hover:bg-accent hover:text-accent-foreground gap-1.5 text-xs shadow-none"
      :class="
        compact ? 'w-auto max-w-36 px-2 py-0 data-[size=sm]:h-7' : 'w-full'
      "
      aria-label="AI profile"
      title="AI profile"
    >
      <span class="flex min-w-0 items-center gap-1.5">
        <UserCog v-if="compact" class="text-muted-foreground size-3.5" />
        <SelectValue placeholder="Select profile" />
      </span>
    </SelectTrigger>
    <CompactSelectMenu v-model:open="menuOpen">
      <SelectItem v-if="inheritLabel" :value="INHERIT_VALUE" class="text-xs">
        {{ inheritLabel }}
      </SelectItem>
      <SelectItem
        v-for="profile in aiStore.config.profiles"
        :key="profile.id"
        :value="profile.id"
        class="text-xs"
      >
        {{ profile.name }}
      </SelectItem>
    </CompactSelectMenu>
  </Select>
</template>
