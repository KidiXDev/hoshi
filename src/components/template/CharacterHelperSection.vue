<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ExternalLink, Plus, Replace } from '@lucide/vue';
import CharacterConvertButton from '@/components/character-helper/CharacterConvertButton.vue';
import CharacterDatasetMissing from '@/components/character-helper/CharacterDatasetMissing.vue';
import CharacterOutputModes from '@/components/character-helper/CharacterOutputModes.vue';
import CharacterOutputText from '@/components/character-helper/CharacterOutputText.vue';
import CharacterRollControls from '@/components/character-helper/CharacterRollControls.vue';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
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
            v-if="store.fieldGroups.length > 0"
            class="flex flex-wrap items-center justify-between gap-2"
          >
            <span class="text-xs font-medium">Include</span>
            <ToggleGroup
              v-model="store.includedGroups"
              type="multiple"
              :spacing="1"
              aria-label="Include"
            >
              <ToggleGroupItem
                v-for="[group, defs] in store.fieldGroups"
                :key="group"
                :value="group"
                :title="defs.map((field) => field.label).join(', ')"
                class="data-[state=on]:bg-primary/15 data-[state=on]:text-primary data-[state=off]:text-muted-foreground h-7 px-2.5 text-xs capitalize data-[state=off]:line-through"
              >
                {{ group }}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
          <div
            v-if="store.prompt"
            class="border-border flex flex-col gap-2.5 border-t pt-3"
          >
            <div class="flex h-8 items-center justify-between gap-2">
              <CharacterOutputModes />
              <CharacterConvertButton v-if="store.outputMode === 'natural'" />
            </div>
            <CharacterOutputText class="max-h-32 text-xs" />
            <div class="grid grid-cols-2 gap-2">
              <Button
                size="sm"
                variant="secondary"
                class="text-xs"
                :disabled="!store.output"
                @click="store.sendToPrompt('append')"
              >
                <Plus class="size-3.5" /> Append
              </Button>
              <Button
                size="sm"
                variant="secondary"
                class="text-xs"
                :disabled="!store.output"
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
