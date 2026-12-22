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
  if (!store.prompt) return;
  try {
    await navigator.clipboard.writeText(store.prompt);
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
      class="border-border flex h-11 shrink-0 items-center justify-between gap-2 border-b pr-2 pl-4"
    >
      <h2 class="text-sm font-semibold">
        Prompt
        <span
          v-if="store.tags.length > 0"
          class="text-muted-foreground ml-1 text-xs font-normal tabular-nums"
        >
          {{ store.tags.length }} tag{{ store.tags.length === 1 ? '' : 's' }}
        </span>
      </h2>
      <Button
        size="sm"
        variant="ghost"
        class="text-xs"
        :disabled="!store.prompt"
        @click="copyPrompt"
      >
        <Check v-if="copied" class="size-3.5 text-emerald-400" />
        <ClipboardCopy v-else class="size-3.5" />
        {{ copied ? 'Copied' : 'Copy' }}
      </Button>
    </div>

    <p
      class="min-h-0 flex-1 overflow-y-auto p-4 text-sm leading-relaxed wrap-break-word"
      :class="store.prompt ? 'select-text' : 'text-muted-foreground'"
    >
      {{
        store.prompt ||
        'Pick a character, then use Usual look or Roll unlocked to build a prompt.'
      }}
    </p>

    <div class="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 px-4 pb-3">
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
        :disabled="!store.prompt"
        title="Append tags to positive prompt and open Workflow Generator"
        @click="emit('sendAndOpenWorkflow')"
      >
        <ArrowUpRight class="size-3.5" /> Send &amp; Open Workflow
      </Button>
      <div class="grid grid-cols-3 gap-2">
        <Button
          size="sm"
          variant="secondary"
          class="text-xs"
          :disabled="!store.prompt"
          title="Append tags to positive prompt without leaving"
          @click="store.sendToPrompt('append')"
        >
          <Plus class="size-3.5" /> Append
        </Button>
        <Button
          size="sm"
          variant="secondary"
          class="text-xs"
          :disabled="!store.prompt"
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
