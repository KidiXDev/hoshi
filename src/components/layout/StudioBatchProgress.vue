<script setup lang="ts">
import { Loader2 } from '@lucide/vue';
import { Progress } from '@/components/ui/progress';

withDefaults(defineProps<{ progress: number; label?: string }>(), {
  label: 'Processing batch...'
});
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <div class="flex items-center justify-between text-xs font-medium">
      <span class="text-primary flex items-center gap-1.5">
        <Loader2 class="h-3 w-3 animate-spin" />
        {{ label }}
      </span>
      <span class="font-mono text-xs">{{ progress }}%</span>
    </div>
    <Progress :model-value="progress" class="h-1.5" />
  </div>
</template>
