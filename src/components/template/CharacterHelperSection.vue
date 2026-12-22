<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ExternalLink, Plus, Replace } from '@lucide/vue';
import CharacterDatasetMissing from '@/components/character-helper/CharacterDatasetMissing.vue';
import CharacterRollControls from '@/components/character-helper/CharacterRollControls.vue';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { displayTag } from '@/services/characterData';
import { useCharacterHelperStore } from '@/stores/characterHelperStore';

const store = useCharacterHelperStore();
const router = useRouter();
const open = ref<string>();

watch(open, (value) => {
  if (value) void store.run(store.load);
});
</script>

<template>
  <Accordion v-model="open" type="single" collapsible class="w-full">
    <AccordionItem value="character-helper" class="border-none">
      <AccordionTrigger
        class="hover:bg-accent rounded-lg px-3 py-2.5 hover:no-underline"
      >
        <div class="flex w-full items-center justify-between pr-3">
          <span
            class="text-muted-foreground text-xs font-bold tracking-wider uppercase"
          >
            Character Helper
          </span>
          <span
            v-if="store.character"
            class="border-primary/30 bg-primary/10 text-primary max-w-48 truncate rounded border px-2 py-0.5 text-xs font-medium capitalize"
          >
            {{ displayTag(store.character) }}
          </span>
        </div>
      </AccordionTrigger>
      <AccordionContent class="px-2.5 pt-2">
        <CharacterDatasetMissing v-if="store.datasetInstalled === false" />
        <div v-else class="flex flex-col gap-3">
          <CharacterRollControls>
            <template #character-actions>
              <Button
                size="xs"
                variant="ghost"
                class="text-muted-foreground"
                title="Edit every field, locks and dice"
                @click="router.push('/character-helper')"
              >
                Full builder <ExternalLink />
              </Button>
            </template>
          </CharacterRollControls>
          <div
            v-if="store.prompt"
            class="border-border flex flex-col gap-2.5 border-t pt-3"
          >
            <p
              class="max-h-32 overflow-y-auto text-xs leading-relaxed wrap-break-word select-text"
            >
              {{ store.prompt }}
            </p>
            <div class="grid grid-cols-2 gap-2">
              <Button
                size="sm"
                variant="secondary"
                class="text-xs"
                @click="store.sendToPrompt('append')"
              >
                <Plus class="size-3.5" /> Append
              </Button>
              <Button
                size="sm"
                variant="secondary"
                class="text-xs"
                @click="store.sendToPrompt('replace')"
              >
                <Replace class="size-3.5" /> Replace
              </Button>
            </div>
          </div>
        </div>
      </AccordionContent>
    </AccordionItem>
  </Accordion>
</template>
