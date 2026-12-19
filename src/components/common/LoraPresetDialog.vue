<script setup lang="ts">
import { computed } from 'vue';
import { Layers, Zap } from '@lucide/vue';
import PresetLibraryDialog from '@/components/common/PresetLibraryDialog.vue';
import { Button } from '@/components/ui/button';
import { useWorkflowStore } from '../../stores/workflowStore';
import type { LibraryListEntry, LoraData } from '../../types/library';
import type { LoraItem } from '../../types/workflow';

const open = defineModel<boolean>('open', { required: true });
const stack = defineModel<LoraItem[]>('loras');
const workflowStore = useWorkflowStore();
const loras = computed({
  get: () => stack.value ?? workflowStore.loras,
  set: (value) => {
    if (stack.value === undefined) workflowStore.loras = value;
    else stack.value = value;
  }
});

function applyLoraPreset(entry: LibraryListEntry, append: boolean) {
  workflowStore.applyLoraPreset(entry.data as LoraData, append, loras.value);
  open.value = false;
}

function buildPreset() {
  const data: LoraData = {
    loras: loras.value.map(({ name, strength, enabled }) => ({
      name,
      strength,
      enabled
    }))
  };
  return { data, detail: `${data.loras.length} LoRAs` };
}
</script>

<template>
  <PresetLibraryDialog
    v-model:open="open"
    category="loras"
    noun="LoRA"
    title="LoRA Stack Presets"
    description="Save and load complete LoRA stacks from your Library."
    :icon="Zap"
    :load-icon="Layers"
    load-label="Load Stack Preset"
    :save-label="`Save Current Stack (${loras.length} LoRAs)`"
    search-placeholder="Search name, description, LoRA file names..."
    empty-title="No LoRA presets found"
    empty-text='No LoRA stack presets in your Library yet. Click "Save Current Stack" to save your configured LoRA stack.'
    name-placeholder="e.g. Masterpiece Anime Style Stack"
    description-placeholder="e.g. For character and color correction"
    folder-label="LoRAs"
    :can-save="loras.length > 0"
    :default-name="() => `LoRA Stack ${new Date().toLocaleDateString()}`"
    :build-preset="buildPreset"
  >
    <template #toolbar="{ count }">
      <div class="text-muted-foreground font-mono text-xs">
        {{ count }} presets available
      </div>
    </template>

    <template #apply="{ entry }">
      <Button
        size="sm"
        variant="outline"
        class="h-7 px-2.5 text-xs"
        title="Append these LoRAs to existing chain"
        @click="applyLoraPreset(entry, true)"
      >
        + Append
      </Button>
      <Button
        size="sm"
        class="bg-primary text-primary-foreground hover:bg-primary/90 h-7 px-3 text-xs font-semibold"
        title="Replace the current LoRA stack"
        @click="applyLoraPreset(entry, false)"
      >
        Apply Stack
      </Button>
    </template>

    <template #save-fields>
      <div class="border-border flex flex-col gap-2.5 border-t pt-3">
        <div class="flex items-center justify-between">
          <span
            class="text-muted-foreground text-xs font-bold tracking-wider uppercase"
          >
            Current LoRA Stack ({{ loras.length }} Items)
          </span>
        </div>

        <div
          v-if="loras.length === 0"
          class="border-border text-muted-foreground rounded-lg border border-dashed p-4 text-center text-xs"
        >
          No LoRAs currently in stack. Add some LoRAs first before saving.
        </div>

        <div v-else class="flex flex-col gap-1.5">
          <div
            v-for="(lora, lIdx) in loras"
            :key="lora.id"
            class="border-border bg-card/60 flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs"
          >
            <div class="flex items-center gap-2 truncate">
              <span class="text-muted-foreground font-mono text-xs font-bold"
                >#{{ lIdx + 1 }}</span
              >
              <span class="truncate font-mono font-medium">{{
                lora.name || '(No model selected)'
              }}</span>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <span
                class="py-0.2 rounded px-1.5 font-mono text-xs font-bold uppercase"
                :class="
                  lora.enabled
                    ? 'bg-emerald-500/10 text-emerald-400'
                    : 'bg-muted text-muted-foreground'
                "
              >
                {{ lora.enabled ? 'Enabled' : 'Disabled' }}
              </span>
              <span
                class="border-border bg-muted text-primary rounded border px-1.5 py-0.5 font-mono text-xs font-bold"
              >
                {{ lora.strength }}x
              </span>
            </div>
          </div>
        </div>
      </div>
    </template>
  </PresetLibraryDialog>
</template>
