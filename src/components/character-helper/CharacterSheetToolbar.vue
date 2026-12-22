<script setup lang="ts">
import { computed } from 'vue';
import { Eraser, Redo2, RotateCcw, Undo2 } from '@lucide/vue';
import CharacterSegments from '@/components/character-helper/CharacterSegments.vue';
import { Button } from '@/components/ui/button';
import {
  useCharacterHelperStore,
  type LockPreset
} from '@/stores/characterHelperStore';

const LOCK_PRESETS: Array<{ value: LockPreset; label: string; title: string }> =
  [
    {
      value: 'identity',
      label: 'Identity',
      title: 'Lock character, subject, hair, eyes, and body'
    },
    {
      value: 'outfit',
      label: 'Outfit',
      title: 'Lock identity plus clothing and accessories'
    },
    { value: 'all', label: 'All', title: 'Lock every field' },
    { value: 'none', label: 'None', title: 'Unlock every field' }
  ];

const store = useCharacterHelperStore();

const hasClearableUnlocked = computed(() =>
  store.unlockedIds.some((id) => (store.fields[id]?.length ?? 0) > 0)
);
</script>

<template>
  <div
    class="border-border flex h-11 shrink-0 items-center justify-between gap-3 border-b px-3"
  >
    <div class="flex items-center gap-2">
      <span class="text-xs font-medium">Lock</span>
      <CharacterSegments
        :model-value="store.activeLockPreset"
        :options="LOCK_PRESETS"
        label="Lock"
        @update:model-value="$event && store.applyLockPreset($event)"
      />
    </div>

    <div class="text-muted-foreground flex items-center gap-1">
      <Button
        v-if="store.hasCustomCounts"
        size="sm"
        variant="ghost"
        class="text-xs"
        title="Reset all dice counts to defaults"
        @click="store.resetCounts"
      >
        <RotateCcw class="size-3.5" /> Reset dice
      </Button>
      <Button
        size="sm"
        variant="ghost"
        class="hover:text-destructive text-xs"
        :disabled="!hasClearableUnlocked"
        title="Clear all unlocked fields"
        @click="store.clearUnlocked"
      >
        <Eraser class="size-3.5" /> Clear
      </Button>
      <Button
        size="iconSm"
        variant="ghost"
        :disabled="!store.canUndo"
        title="Undo (Ctrl+Z)"
        @click="store.undo"
      >
        <Undo2 class="size-3.5" />
      </Button>
      <Button
        size="iconSm"
        variant="ghost"
        :disabled="!store.canRedo"
        title="Redo (Ctrl+Y)"
        @click="store.redo"
      >
        <Redo2 class="size-3.5" />
      </Button>
    </div>
  </div>
</template>
