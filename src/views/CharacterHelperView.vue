<script setup lang="ts">
import { useEventListener } from '@vueuse/core';
import { computed, onMounted, shallowRef, useTemplateRef } from 'vue';
import { useRouter } from 'vue-router';
import {
  BookOpen,
  Dices,
  Image as ImageIcon,
  Loader2,
  Settings
} from '@lucide/vue';
import CharacterDatasetMissing from '@/components/character-helper/CharacterDatasetMissing.vue';
import CharacterFieldGroup from '@/components/character-helper/CharacterFieldGroup.vue';
import CharacterPromptPanel from '@/components/character-helper/CharacterPromptPanel.vue';
import CharacterRollControls from '@/components/character-helper/CharacterRollControls.vue';
import CharacterSheetToolbar from '@/components/character-helper/CharacterSheetToolbar.vue';
import SaveCharacterToLibraryDialog from '@/components/character-helper/SaveCharacterToLibraryDialog.vue';
import NoticeBanner from '@/components/layout/NoticeBanner.vue';
import PageLayout from '@/components/layout/PageLayout.vue';
import StudioLayout from '@/components/layout/StudioLayout.vue';
import { useScrollMemory } from '@/composables/useScrollMemory';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  CHARACTER_FIELD,
  rebuildPercent,
  type CharacterField
} from '@/services/characterData';
import { wikiPath } from '@/services/danbooruWiki';
import { useCharacterHelperStore } from '@/stores/characterHelperStore';

defineOptions({ name: 'CharacterHelperView' });

const FIELD_HINTS: Record<string, string> = {
  character: 'character and series',
  subject: 'who is in the picture',
  hair: 'colour, length, style',
  eyes: 'colour, pupils, eyebrows',
  body: 'ears, horns, tail, wings, build',
  outfit: 'whole-body clothing',
  top: 'shirts, jackets, sleeves, neckwear',
  bottom: 'skirts, trousers',
  legwear: 'legwear and footwear',
  accessories: 'headwear, jewellery, gloves, held items',
  expression: 'face',
  pose: 'posture, gestures, gaze',
  view: 'framing and camera angle',
  background: 'setting, lighting, props'
};

const router = useRouter();
const store = useCharacterHelperStore();
const saveDialogOpen = shallowRef(false);
useScrollMemory('character-helper', useTemplateRef('fieldsScroll'));

const groups = computed(() => {
  const out = new Map<string, CharacterField[]>();
  for (const field of store.fieldDefs) {
    if (field.id === CHARACTER_FIELD) continue;
    out.set(field.group, [...(out.get(field.group) ?? []), field]);
  }
  return [...out];
});

const rebuildStatusText = computed(() => {
  const progress = store.rebuildProgress;
  if (!progress) return 'Rebuilding Character Helper dataset…';
  return `Rebuilding dataset (${rebuildPercent(progress)}%) · ${progress.label}`;
});

function openSettings() {
  void router.push({ path: '/settings', query: { tab: 'character' } });
}

function openWiki(tag: string) {
  void router.push(wikiPath(tag));
}

function openBooru(tag: string) {
  void router.push({ path: '/booru', query: { q: tag } });
}

function sendAndOpenWorkflow() {
  if (!store.prompt) return;
  store.sendToPrompt('append');
  void router.push('/workflow');
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.isContentEditable
  );
}

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (isEditableElement(event.target)) return;
  const key = event.key.toLowerCase();
  if (key === 'z' && !event.shiftKey && store.canUndo) {
    event.preventDefault();
    store.undo();
  } else if (
    (key === 'y' || (key === 'z' && event.shiftKey)) &&
    store.canRedo
  ) {
    event.preventDefault();
    store.redo();
  }
});

onMounted(() => store.run(store.load));
</script>

<template>
  <PageLayout
    title="Character Helper"
    subtitle="Build a character prompt from Danbooru tag statistics"
    header-class="bg-card/60 px-5 py-3"
    content-class="flex flex-col overflow-hidden p-0"
  >
    <template #icon>
      <Dices class="size-4" />
    </template>
    <template #actions>
      <Button
        variant="outline"
        size="iconSm"
        title="Character Helper settings"
        @click="openSettings"
      >
        <Settings class="size-3.5" />
      </Button>
    </template>

    <template #below-header>
      <div v-if="store.rebuilding" class="border-border border-b px-5 py-2">
        <NoticeBanner tone="info">
          <span class="inline-flex items-center gap-2">
            <Loader2 class="size-3.5 shrink-0 animate-spin" />
            <span>{{ rebuildStatusText }}</span>
          </span>
          <template #actions>
            <Button
              size="sm"
              variant="ghost"
              class="h-7 shrink-0 text-xs"
              @click="openSettings"
            >
              View progress
            </Button>
          </template>
        </NoticeBanner>
      </div>

      <CharacterRollControls
        v-if="store.datasetInstalled"
        class="border-border bg-card shrink-0 border-b px-5 pt-2 pb-3"
      >
        <template v-if="store.character" #character-actions>
          <Button
            variant="ghost"
            size="iconXs"
            class="text-muted-foreground"
            title="Open character in Danbooru Wiki"
            @click="openWiki(store.character)"
          >
            <BookOpen />
          </Button>
          <Button
            variant="ghost"
            size="iconXs"
            class="text-muted-foreground"
            title="Search character in Booru Gallery"
            @click="openBooru(store.character)"
          >
            <ImageIcon />
          </Button>
        </template>
      </CharacterRollControls>
    </template>

    <!-- Loading skeleton -->
    <div
      v-if="store.datasetInstalled === null"
      class="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_30%] gap-3 overflow-hidden p-3"
    >
      <Skeleton class="h-full rounded-xl" />
      <Skeleton class="h-full rounded-xl" />
    </div>

    <div
      v-else-if="store.datasetInstalled === false"
      class="flex flex-1 items-center justify-center p-6"
    >
      <CharacterDatasetMissing class="w-full max-w-md" />
    </div>

    <StudioLayout
      v-else
      :sidebar-size="70"
      :sidebar-min-size="55"
      :sidebar-max-size="75"
      :preview-min-size="25"
    >
      <template #sidebar>
        <div
          class="border-border bg-card flex h-full flex-col overflow-hidden rounded-xl border"
        >
          <CharacterSheetToolbar />
          <div ref="fieldsScroll" class="min-h-0 flex-1 overflow-y-auto">
            <div
              class="grid grid-cols-[2rem_6rem_minmax(0,1fr)_2rem_4.5rem_2rem] gap-x-1 px-3"
            >
              <CharacterFieldGroup
                v-for="[group, defs] in groups"
                :key="group"
                :group="group"
                :fields="defs"
                :hints="FIELD_HINTS"
              />
            </div>
          </div>
        </div>
      </template>

      <CharacterPromptPanel
        @save-to-library="saveDialogOpen = true"
        @send-and-open-workflow="sendAndOpenWorkflow"
      />
    </StudioLayout>

    <SaveCharacterToLibraryDialog v-model:open="saveDialogOpen" />
  </PageLayout>
</template>
