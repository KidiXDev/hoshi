<script setup lang="ts">
import { computed } from 'vue';
import { Dices, Eraser, Plus } from '@lucide/vue';
import CharacterFieldRow from '@/components/character-helper/CharacterFieldRow.vue';
import CharacterLockToggle from '@/components/character-helper/CharacterLockToggle.vue';
import { Button } from '@/components/ui/button';
import type { CharacterField } from '@/services/characterData';
import { useCharacterHelperStore } from '@/stores/characterHelperStore';

const props = defineProps<{
  group: string;
  fields: CharacterField[];
  hints: Record<string, string>;
}>();

const store = useCharacterHelperStore();

const groupIds = computed(() => props.fields.map((f) => f.id));
const dropped = computed(() => !store.includedGroups.includes(props.group));
const allLocked = computed(() =>
  groupIds.value.every((id) => store.isLocked(id))
);
const hasClearableTags = computed(() =>
  groupIds.value.some(
    (id) => !store.isLocked(id) && (store.fields[id]?.length ?? 0) > 0
  )
);

function updateCount(id: string, value: number) {
  store.counts[id] = value;
}
</script>

<template>
  <section
    class="border-border col-span-full grid grid-cols-subgrid gap-y-0.5 border-b py-2 last:border-b-0"
  >
    <div class="col-span-full grid grid-cols-subgrid items-center">
      <CharacterLockToggle
        :locked="allLocked"
        :label="`all ${props.group} fields`"
        @toggle="store.setGroupLock(groupIds, !allLocked)"
      />
      <div class="col-span-2 flex items-center gap-2">
        <h2 class="text-sm font-semibold capitalize">{{ props.group }}</h2>
        <Button
          v-if="dropped"
          variant="outline"
          size="xs"
          :title="`Include ${props.group} in the prompt`"
          @click="store.includedGroups = [...store.includedGroups, props.group]"
        >
          <Plus /> Not in prompt
        </Button>
      </div>
      <Button
        variant="ghost"
        size="iconSm"
        class="text-muted-foreground hover:text-destructive"
        :class="{ invisible: !hasClearableTags }"
        :title="`Clear unlocked ${props.group} fields`"
        @click="store.clearGroup(groupIds)"
      >
        <Eraser class="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        class="col-span-2 justify-end pr-2 text-xs"
        :disabled="store.busy || allLocked"
        :title="`Roll unlocked ${props.group} fields`"
        @click="store.run(() => store.rollGroup(groupIds))"
      >
        <Dices class="size-3.5" /> Roll group
      </Button>
    </div>

    <CharacterFieldRow
      v-for="field in props.fields"
      :key="field.id"
      :class="{ 'opacity-50': dropped }"
      :field="field"
      :tags="store.fields[field.id] ?? []"
      :locked="store.isLocked(field.id)"
      :count="store.counts[field.id] ?? field.count"
      :hint="props.hints[field.id]"
      :busy="store.busy"
      @update:tags="store.setField(field.id, $event)"
      @update:count="updateCount(field.id, $event)"
      @toggle-lock="store.toggleLock(field.id)"
      @clear="store.clearField(field.id)"
      @roll="store.run(() => store.roll([field.id]))"
    />
  </section>
</template>
