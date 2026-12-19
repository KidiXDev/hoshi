<script setup lang="ts">
import { RotateCcw, ZoomIn, ZoomOut } from '@lucide/vue';
import { Button } from '@/components/ui/button';

defineProps<{ zoom: number; transformed: boolean }>();
defineEmits<{ zoomIn: []; zoomOut: []; reset: [] }>();
</script>

<template>
  <span
    class="rounded-md border border-white/10 bg-black/50 px-2 py-1 font-mono text-xs text-white/80 backdrop-blur-md"
  >
    {{ Math.round(zoom * 100) }}%
  </span>
  <Button
    size="iconSm"
    variant="ghost"
    class="h-8 w-8 text-white/80 hover:bg-white/10 hover:text-white"
    title="Zoom Out (-)"
    @click="$emit('zoomOut')"
  >
    <ZoomOut class="h-4 w-4" />
  </Button>
  <Button
    size="iconSm"
    variant="ghost"
    class="h-8 w-8 text-white/80 hover:bg-white/10 hover:text-white"
    title="Zoom In (+)"
    @click="$emit('zoomIn')"
  >
    <ZoomIn class="h-4 w-4" />
  </Button>
  <Button
    v-if="transformed"
    size="iconSm"
    variant="ghost"
    class="h-8 w-8 text-white/80 hover:bg-white/10 hover:text-white"
    title="Reset Zoom & Pan (0)"
    @click="$emit('reset')"
  >
    <RotateCcw class="h-3.5 w-3.5" />
  </Button>
</template>
