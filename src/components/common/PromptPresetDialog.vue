<script setup lang="ts">
import { ref } from 'vue';
import { Bookmark, Check, Copy, FileText, RotateCcw } from '@lucide/vue';
import PresetLibraryDialog from '@/components/common/PresetLibraryDialog.vue';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  useWorkflowStore,
  type PromptPresetTarget
} from '../../stores/workflowStore';
import type { LibraryListEntry, PromptData } from '../../types/library';

const open = defineModel<boolean>('open', { required: true });
const workflowStore = useWorkflowStore();
const appendMode = ref(false);
const copiedEntryId = ref<string | null>(null);
const saveType = ref<'both' | 'positive' | 'negative'>('both');
const editPositivePrompt = ref('');
const editNegativePrompt = ref('');

function resetToCurrentPrompt() {
  editPositivePrompt.value = workflowStore.positivePrompt;
  editNegativePrompt.value = workflowStore.negativePrompt;
}

const promptData = (entry: LibraryListEntry) => entry.data as PromptData;

function applyPrompt(entry: LibraryListEntry, target: PromptPresetTarget) {
  workflowStore.applyPromptPreset(promptData(entry), target, appendMode.value);
  open.value = false;
}

function buildPreset() {
  const data: PromptData = {
    type: saveType.value,
    positive:
      saveType.value === 'negative' ? undefined : editPositivePrompt.value,
    negative:
      saveType.value === 'positive' ? undefined : editNegativePrompt.value
  };
  return { data };
}

async function copyPromptText(entry: LibraryListEntry) {
  const { positive, negative } = promptData(entry);
  const text = [positive, negative].filter(Boolean).join('\n\nNegative:\n');
  await navigator.clipboard.writeText(text);
  copiedEntryId.value = entry.id;
  setTimeout(() => {
    if (copiedEntryId.value === entry.id) copiedEntryId.value = null;
  }, 1500);
}
</script>

<template>
  <PresetLibraryDialog
    v-model:open="open"
    category="prompts"
    noun="prompt"
    title="Prompt Presets"
    description="Save, load, and manage prompt presets from your Library."
    :icon="Bookmark"
    :load-icon="FileText"
    load-label="Load Preset"
    save-label="Save Current Prompt"
    search-placeholder="Search name, description, prompt text..."
    empty-title="No presets found"
    empty-text='No prompt presets in your Library yet. Click "Save Current Prompt" to create one.'
    name-placeholder="e.g. Masterpiece Cyberpunk Anime"
    description-placeholder="e.g. Optimized for anime SDXL checkpoints"
    folder-label="Prompts"
    :can-save="true"
    :default-name="() => `Preset ${new Date().toLocaleDateString()}`"
    :build-preset="buildPreset"
    @opened="resetToCurrentPrompt"
  >
    <template #toolbar>
      <div class="border-border flex items-center gap-1.5 border-l pl-3">
        <Label
          class="text-muted-foreground hover:text-foreground flex cursor-pointer items-center gap-1.5 text-xs"
        >
          <input
            v-model="appendMode"
            type="checkbox"
            class="text-primary accent-primary rounded"
          />
          <span class="text-xs font-medium">Append missing tags</span>
        </Label>
      </div>
    </template>

    <template #manage="{ entry }">
      <Button
        size="iconSm"
        variant="ghost"
        class="text-muted-foreground hover:text-foreground h-7 w-7"
        title="Copy Prompt Text"
        @click="copyPromptText(entry)"
      >
        <Check
          v-if="copiedEntryId === entry.id"
          class="h-3.5 w-3.5 text-emerald-400"
        />
        <Copy v-else class="h-3.5 w-3.5" />
      </Button>
    </template>

    <template #apply="{ entry }">
      <template v-if="promptData(entry).type === 'both'">
        <Button
          size="sm"
          variant="outline"
          class="h-7 px-2 text-xs"
          title="Apply positive only"
          @click="applyPrompt(entry, 'positive')"
        >
          + Pos
        </Button>
        <Button
          size="sm"
          variant="outline"
          class="h-7 px-2 text-xs"
          title="Apply negative only"
          @click="applyPrompt(entry, 'negative')"
        >
          − Neg
        </Button>
      </template>
      <Button
        size="sm"
        class="bg-primary text-primary-foreground hover:bg-primary/90 h-7 px-2.5 text-xs font-semibold"
        @click="applyPrompt(entry, 'both')"
      >
        {{ appendMode ? 'Append' : 'Apply' }}
      </Button>
    </template>

    <template #save-fields>
      <div class="flex flex-col gap-1.5">
        <Label class="text-foreground text-xs font-bold"
          >Preset Scope / Target</Label
        >
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="st in [
              {
                val: 'both',
                title: 'Both Prompts',
                desc: 'Save Positive & Negative'
              },
              {
                val: 'positive',
                title: 'Positive Only',
                desc: 'Save only Positive'
              },
              {
                val: 'negative',
                title: 'Negative Only',
                desc: 'Save only Negative'
              }
            ]"
            :key="st.val"
            type="button"
            class="border-border hover:border-primary/60 flex cursor-pointer flex-col gap-0.5 rounded-lg border p-2.5 text-left transition-all"
            :class="
              saveType === st.val
                ? 'border-primary bg-primary/10 ring-primary/20 ring-1'
                : 'bg-card text-muted-foreground'
            "
            @click="saveType = st.val as any"
          >
            <span class="text-foreground text-xs font-bold">{{
              st.title
            }}</span>
            <span class="text-muted-foreground text-xs">{{ st.desc }}</span>
          </button>
        </div>
      </div>

      <!-- Editable Prompt Content -->
      <div class="border-border flex flex-col gap-3 border-t pt-3.5">
        <div class="flex items-center justify-between">
          <span
            class="text-muted-foreground text-xs font-bold tracking-wider uppercase"
          >
            Prompt Content to Save
          </span>
          <button
            type="button"
            class="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 font-mono text-xs transition-colors"
            title="Reset to current workflow prompt"
            @click="resetToCurrentPrompt"
          >
            <RotateCcw class="text-primary h-3 w-3" />
            <span>Reset to Workflow</span>
          </button>
        </div>

        <div
          v-if="saveType === 'both' || saveType === 'positive'"
          class="flex flex-col gap-1.5"
        >
          <div class="flex items-center justify-between">
            <span class="font-mono text-xs font-bold text-emerald-400 uppercase"
              >Positive Prompt</span
            >
            <span class="text-muted-foreground font-mono text-xs"
              >Editable</span
            >
          </div>
          <Textarea
            v-model="editPositivePrompt"
            rows="3"
            placeholder="Type or edit positive prompt to save..."
            class="bg-background focus:ring-primary/30 font-mono text-xs leading-relaxed"
          />
        </div>

        <div
          v-if="saveType === 'both' || saveType === 'negative'"
          class="flex flex-col gap-1.5"
        >
          <div class="flex items-center justify-between">
            <span class="font-mono text-xs font-bold text-rose-400 uppercase"
              >Negative Prompt</span
            >
            <span class="text-muted-foreground font-mono text-xs"
              >Editable</span
            >
          </div>
          <Textarea
            v-model="editNegativePrompt"
            rows="3"
            placeholder="Type or edit negative prompt to save..."
            class="bg-background focus:ring-primary/30 font-mono text-xs leading-relaxed"
          />
        </div>
      </div>
    </template>
  </PresetLibraryDialog>
</template>
