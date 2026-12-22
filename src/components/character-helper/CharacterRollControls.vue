<script setup lang="ts">
import { Dices, Shirt } from '@lucide/vue';
import CharacterFieldInput from '@/components/character-helper/CharacterFieldInput.vue';
import CharacterLockToggle from '@/components/character-helper/CharacterLockToggle.vue';
import CharacterRatingSelect from '@/components/character-helper/CharacterRatingSelect.vue';
import { Button } from '@/components/ui/button';
import {
  CHARACTER_FIELD,
  type CharacterSuggestion
} from '@/services/characterData';
import { useCharacterHelperStore } from '@/stores/characterHelperStore';

const store = useCharacterHelperStore();

function pickCharacter(item: CharacterSuggestion) {
  if (item.kind === 'character') store.setCharacter(item.tag, item.series);
}
</script>

<template>
  <div class="@container">
    <div
      class="grid grid-cols-1 gap-3 @4xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] @4xl:gap-5"
    >
      <div class="flex min-w-0 flex-col gap-1">
        <div class="flex h-6 items-center justify-between gap-2">
          <span class="text-xs font-medium">Character</span>
          <div class="flex items-center gap-1">
            <slot name="character-actions" />
          </div>
        </div>
        <div class="flex items-start gap-1">
          <CharacterLockToggle
            :locked="store.isLocked(CHARACTER_FIELD)"
            label="character"
            @toggle="store.toggleLock(CHARACTER_FIELD)"
          />
          <CharacterFieldInput
            :field="CHARACTER_FIELD"
            :model-value="store.fields[CHARACTER_FIELD] ?? []"
            label="Character"
            placeholder="Search a character..."
            @update:model-value="store.setField(CHARACTER_FIELD, $event)"
            @pick="pickCharacter"
          />
          <Button
            variant="ghost"
            size="iconSm"
            class="text-muted-foreground"
            :disabled="store.busy"
            title="Roll a random character"
            @click="store.run(() => store.roll([CHARACTER_FIELD]))"
          >
            <Dices class="size-3.5" />
          </Button>
        </div>
      </div>

      <div class="flex min-w-0 flex-col gap-1">
        <span class="flex h-6 items-center text-xs font-medium">
          Must include
        </span>
        <CharacterFieldInput
          v-model="store.mustInclude"
          field=""
          label="Must include"
          placeholder="Tags kept by every roll..."
        />
      </div>

      <div class="flex flex-wrap items-center gap-2 @4xl:items-start @4xl:pt-7">
        <Button
          size="sm"
          variant="outline"
          class="flex-1 text-xs"
          :disabled="store.busy || !store.character"
          @click="store.run(store.usualLook)"
        >
          <Shirt class="size-3.5" /> Usual look
        </Button>
        <CharacterRatingSelect />
        <Button
          size="sm"
          class="flex-1 text-xs font-semibold"
          :disabled="store.busy || store.unlockedIds.length === 0"
          title="Roll every unlocked field"
          @click="store.run(() => store.roll())"
        >
          <Dices class="size-3.5" /> Roll unlocked
        </Button>
      </div>
    </div>
  </div>
</template>
