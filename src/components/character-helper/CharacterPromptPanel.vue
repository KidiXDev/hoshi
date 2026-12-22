<script setup lang="ts">
import { onUnmounted, shallowRef } from 'vue';
import {
  ArrowUpRight,
  BookmarkPlus,
  Check,
  ClipboardCopy,
  Plus,
  Replace
} from '@lucide/vue';
import { toast } from 'vue-sonner';
import CharacterConvertButton from '@/components/character-helper/CharacterConvertButton.vue';
import CharacterOutputModes from '@/components/character-helper/CharacterOutputModes.vue';
import CharacterOutputText from '@/components/character-helper/CharacterOutputText.vue';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useCharacterHelperStore } from '@/stores/characterHelperStore';

const emit = defineEmits<{
  saveToLibrary: [];
  sendAndOpenWorkflow: [];
}>();

const store = useCharacterHelperStore();
const copied = shallowRef(false);
let copyTimer: ReturnType<typeof setTimeout> | undefined;

async function copyPrompt() {
  if (!store.output) return;
  try {
    await navigator.clipboard.writeText(store.output);
    copied.value = true;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copied.value = false;
    }, 1500);
    toast.success('Prompt copied');
  } catch {
    toast.error('Failed to copy to clipboard');
  }
}

onUnmounted(() => {
  clearTimeout(copyTimer);
});
</script>

<template>
  <aside
    aria-label="Prompt"
    class="border-border bg-card flex h-full flex-col overflow-hidden rounded-xl border"
  >
    <div
      class="border-border flex h-11 shrink-0 items-center justify-between gap-2 border-b px-2"
    >
      <CharacterOutputModes />
      <Button
        size="sm"
        variant="ghost"
        class="text-xs"
        :disabled="!store.output"
        @click="copyPrompt"
      >
        <Check v-if="copied" class="size-3.5 text-emerald-400" />
        <ClipboardCopy v-else class="size-3.5" />
        {{ copied ? 'Copied' : 'Copy' }}
      </Button>
    </div>

    <CharacterOutputText class="min-h-0 flex-1 p-4 text-sm" />

    <div v-if="store.outputMode === 'natural'" class="flex shrink-0 px-4 pb-3">
      <CharacterConvertButton />
    </div>
    <div
      v-else
      class="flex h-11 shrink-0 flex-wrap items-center gap-x-5 gap-y-2 px-4 pb-3"
    >
      <div class="flex items-center gap-2">
        <Switch id="character-spaces" v-model="store.spaces" />
        <Label for="character-spaces" class="text-xs">Spaces</Label>
      </div>
      <div class="flex items-center gap-2">
        <Switch id="character-escape" v-model="store.escape" />
        <Label for="character-escape" class="text-xs">Escape brackets</Label>
      </div>
    </div>

    <div class="border-border flex shrink-0 flex-col gap-2 border-t p-3">
      <Button
        size="sm"
        class="w-full text-xs font-semibold"
        :disabled="!store.output"
        title="Append to positive prompt and open Workflow Generator"
        @click="emit('sendAndOpenWorkflow')"
      >
        <ArrowUpRight class="size-3.5" /> Send &amp; Open Workflow
      </Button>
      <div class="grid grid-cols-3 gap-2">
        <Button
          size="sm"
          variant="secondary"
          class="text-xs"
          :disabled="!store.output"
          title="Append to positive prompt without leaving"
          @click="store.sendToPrompt('append')"
        >
          <Plus class="size-3.5" /> Append
        </Button>
        <Button
          size="sm"
          variant="secondary"
          class="text-xs"
          :disabled="!store.output"
          title="Replace positive prompt without leaving"
          @click="store.sendToPrompt('replace')"
        >
          <Replace class="size-3.5" /> Replace
        </Button>
        <Button
          size="sm"
          variant="secondary"
          class="text-xs"
          :disabled="!store.prompt"
          title="Save this build to your Character Library"
          @click="emit('saveToLibrary')"
        >
          <BookmarkPlus class="size-3.5" /> Save
        </Button>
      </div>
    </div>
  </aside>
</template>
