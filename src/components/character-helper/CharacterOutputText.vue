<script setup lang="ts">
import { computed } from 'vue';
import { useCharacterHelperStore } from '@/stores/characterHelperStore';

const store = useCharacterHelperStore();

const placeholder = computed(() => {
  if (!store.prompt)
    return 'Pick a character, then use Usual look or Roll unlocked to build a prompt.';
  return store.converting ? 'Converting...' : 'Not converted yet';
});
</script>

<template>
  <p
    aria-live="polite"
    class="overflow-y-auto leading-relaxed wrap-break-word"
    :class="store.output ? 'select-text' : 'text-muted-foreground'"
  >
    {{ store.output || placeholder }}
  </p>
</template>
