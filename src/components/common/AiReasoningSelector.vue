<script setup lang="ts">
import {
  Select,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Brain } from '@lucide/vue';
import { Field, FieldLabel } from '@/components/ui/field';
import { REASONING_EFFORTS } from '@/services/aiService';
import { useAiStore } from '@/stores/aiStore';
import CompactSelectMenu from '@/components/common/CompactSelectMenu.vue';
import { computed, shallowRef } from 'vue';

const props = defineProps<{
  disabled?: boolean;
  compact?: boolean;
  profileId?: string;
  modelId?: string;
}>();
const aiStore = useAiStore();
const menuOpen = shallowRef(false);
const profile = computed(
  () =>
    aiStore.config.profiles.find((p) => p.id === props.profileId) ??
    aiStore.activeProfile
);
</script>

<template>
  <Field
    v-if="aiStore.canReason(profile, modelId)"
    :class="compact ? 'w-auto shrink-0' : 'gap-1.5'"
  >
    <FieldLabel v-if="!compact" class="text-xs">Reasoning Effort</FieldLabel>
    <Select
      v-model="profile.reasoningEffort"
      v-model:open="menuOpen"
      :disabled="disabled"
      @update:model-value="aiStore.saveConfig()"
    >
      <SelectTrigger
        size="sm"
        class="bg-background/50 hover:bg-accent hover:text-accent-foreground gap-1.5 text-xs shadow-none"
        :class="
          compact ? 'w-auto px-2 py-0 data-[size=sm]:h-7' : 'w-full px-2.5'
        "
        aria-label="Reasoning effort"
        title="Reasoning effort; uses the response token budget"
      >
        <span class="flex min-w-0 items-center gap-1.5">
          <Brain v-if="compact" class="text-muted-foreground size-3.5" />
          <SelectValue placeholder="Default" />
        </span>
      </SelectTrigger>
      <CompactSelectMenu v-model:open="menuOpen">
        <SelectItem
          v-for="effort in REASONING_EFFORTS"
          :key="effort"
          :value="effort"
          class="text-xs"
        >
          {{
            effort === 'xhigh'
              ? 'Extra High'
              : effort.charAt(0).toUpperCase() + effort.slice(1)
          }}
        </SelectItem>
      </CompactSelectMenu>
    </Select>
  </Field>
</template>
