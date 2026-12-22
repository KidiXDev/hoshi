<script setup lang="ts">
import { Lock, LockOpen } from '@lucide/vue';
import { Button } from '@/components/ui/button';

const props = defineProps<{ locked: boolean; label: string }>();
const emit = defineEmits<{ toggle: [] }>();
</script>

<template>
  <Button
    variant="ghost"
    size="iconSm"
    :class="
      props.locked
        ? 'bg-primary/15 text-primary hover:bg-primary/25 hover:text-primary'
        : 'text-muted-foreground'
    "
    :aria-pressed="props.locked"
    :title="`${props.locked ? 'Unlock' : 'Lock'} ${props.label}`"
    @click="emit('toggle')"
  >
    <Lock v-if="props.locked" class="size-3.5" />
    <LockOpen v-else class="size-3.5" />
  </Button>
</template>
