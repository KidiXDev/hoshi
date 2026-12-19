<script setup lang="ts">
import { Folder, Loader2, Trash2 } from '@lucide/vue';
import type { Component } from 'vue';
import { Button } from '@/components/ui/button';
import { useLauncherStore } from '@/stores/launcherStore';

defineProps<{
  total: number;
  completed: number;
  processing: number;
  isSubmitting: boolean;
  runLabel: string;
  runIcon: Component;
  canRun: boolean;
  readyCount: number;
}>();
const emit = defineEmits<{ clear: []; run: [] }>();
const launcherStore = useLauncherStore();
</script>
<template>
  <header
    class="border-border bg-card/60 flex h-11 shrink-0 items-center justify-between border-b px-4 backdrop-blur-xs"
  >
    <div class="flex items-center gap-2.5">
      <slot name="identity" />
      <Button
        variant="ghost"
        size="sm"
        class="text-muted-foreground hover:text-foreground h-7 gap-1.5 px-2 text-xs"
        title="Open ComfyUI Output Directory"
        @click="launcherStore.openOutputFolder()"
      >
        <Folder class="h-3.5 w-3.5" />
        <span>Outputs</span>
      </Button>
    </div>
    <div class="flex items-center gap-2">
      <div
        v-if="total > 0"
        class="bg-secondary/60 text-muted-foreground flex items-center gap-2 rounded-lg px-2.5 py-1 font-mono text-xs"
      >
        <span><strong class="text-foreground">{{ total }}</strong> total</span>
        <span class="text-muted-foreground/40">•</span>
        <span
          ><strong class="text-emerald-400">{{ completed }}</strong> done</span
        >
        <span v-if="processing > 0" class="text-muted-foreground/40">•</span>
        <span
          v-if="processing > 0"
          class="text-primary flex items-center gap-1"
        >
          <Loader2 class="h-3 w-3 animate-spin" />
          {{ processing }} active
        </span>
      </div>

      <div v-if="total > 0" class="bg-border h-4 w-px" />

      <Button
        v-if="total > 0"
        variant="outline"
        size="sm"
        class="h-7 text-xs"
        :disabled="isSubmitting || processing > 0"
        @click="emit('clear')"
      >
        <Trash2 class="mr-1 h-3.5 w-3.5" />
        Clear All
      </Button>

      <Button
        size="sm"
        class="h-7 gap-1.5 text-xs font-semibold shadow-xs"
        :disabled="!canRun"
        @click="emit('run')"
      >
        <Loader2 v-if="isSubmitting" class="h-3.5 w-3.5 animate-spin" />
        <component :is="runIcon" v-else class="h-3.5 w-3.5" />
        <span>{{ runLabel }} {{ readyCount ? `(${readyCount})` : '' }}</span>
      </Button>
    </div>
  </header>
</template>
