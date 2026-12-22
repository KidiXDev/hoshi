<script setup lang="ts">
import { computed } from 'vue';
import CharacterSegments from '@/components/character-helper/CharacterSegments.vue';
import {
  useCharacterHelperStore,
  type PromptOutput
} from '@/stores/characterHelperStore';

const store = useCharacterHelperStore();

const options = computed<Array<{ value: PromptOutput; label: string }>>(() => [
  {
    value: 'tags',
    label: store.tags.length > 0 ? `Tags (${store.tags.length})` : 'Tags'
  },
  { value: 'natural', label: 'Natural language' }
]);
</script>

<template>
  <CharacterSegments
    :model-value="store.outputMode"
    :options="options"
    label="Prompt format"
    @update:model-value="$event && (store.outputMode = $event)"
  />
</template>
