<script setup lang="ts">
import { ref, type HTMLAttributes } from 'vue';
import PromptSuggestionOptions from '@/components/prompt/PromptSuggestionOptions.vue';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useTagSuggestions } from '@/composables/useTagSuggestions';

// Input/Textarea with the same tag autocomplete as the prompt section.
// Dropdown is fixed + teleported to body so it escapes dialogs and scroll containers.
const props = defineProps<{
  multiline?: boolean;
  placeholder?: string;
  rows?: number | string;
  class?: HTMLAttributes['class'];
}>();
const model = defineModel<string>({ required: true });

const field = ref<{ $el: HTMLInputElement | HTMLTextAreaElement }>();
const {
  suggestions,
  activeIndex,
  dropdownStyle,
  scheduleSuggestions,
  closeSuggestionsAfterBlur,
  selectSuggestion,
  handleSuggestionKeydown
} = useTagSuggestions(model, () => field.value?.$el ?? null);
</script>

<template>
  <component
    :is="multiline ? Textarea : Input"
    ref="field"
    v-model="model"
    :placeholder="placeholder"
    :rows="multiline ? rows : undefined"
    :class="props.class"
    autocomplete="off"
    @input="scheduleSuggestions"
    @keydown="handleSuggestionKeydown"
    @blur="closeSuggestionsAfterBlur"
  />
  <Teleport to="body">
    <div
      v-if="suggestions.length > 0"
      ref="suggestionList"
      role="listbox"
      :style="dropdownStyle"
      class="border-border bg-popover/95 fixed z-50 max-h-56 overflow-y-auto rounded-lg border p-1 shadow-xl backdrop-blur-md"
    >
      <PromptSuggestionOptions
        :suggestions="suggestions"
        :active-index="activeIndex"
        @select="selectSuggestion"
      />
    </div>
  </Teleport>
</template>
