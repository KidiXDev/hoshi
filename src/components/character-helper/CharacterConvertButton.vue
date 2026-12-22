<script setup lang="ts">
import { Sparkles, Square } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { useCharacterHelperStore } from '@/stores/characterHelperStore';

const store = useCharacterHelperStore();
</script>

<template>
  <Button
    v-if="store.converting"
    size="sm"
    variant="outline"
    class="text-xs"
    @click="store.stopConversion"
  >
    <Square class="size-3.5" /> Stop
  </Button>
  <Button
    v-else
    size="sm"
    variant="outline"
    class="text-xs"
    :disabled="!store.prompt"
    @click="store.convertToNatural"
  >
    <Sparkles class="size-3.5" />
    {{ store.naturalPrompt ? 'Convert again' : 'Convert' }}
  </Button>
</template>
