<script setup lang="ts">
import { Dices, Eraser } from '@lucide/vue';
import CharacterFieldInput from '@/components/character-helper/CharacterFieldInput.vue';
import CharacterLockToggle from '@/components/character-helper/CharacterLockToggle.vue';
import { Button } from '@/components/ui/button';
import {
  NumberField,
  NumberFieldContent,
  NumberFieldDecrement,
  NumberFieldIncrement,
  NumberFieldInput
} from '@/components/ui/number-field';
import type { CharacterField } from '@/services/characterData';
import { MAX_DICE_COUNT } from '@/stores/characterHelperStore';

const props = defineProps<{
  field: CharacterField;
  tags: string[];
  locked: boolean;
  count: number;
  hint?: string;
  busy: boolean;
}>();

const emit = defineEmits<{
  'update:tags': [tags: string[]];
  'update:count': [count: number];
  toggleLock: [];
  clear: [];
  roll: [];
}>();
</script>

<template>
  <div class="col-span-full grid grid-cols-subgrid items-start">
    <CharacterLockToggle
      :locked="props.locked"
      :label="props.field.label"
      @toggle="emit('toggleLock')"
    />
    <span
      class="text-muted-foreground truncate text-sm leading-8 capitalize"
      :title="props.hint"
    >
      {{ props.field.label }}
    </span>
    <CharacterFieldInput
      :field="props.field.id"
      :model-value="props.tags"
      :label="props.field.label"
      :placeholder="props.hint"
      @update:model-value="emit('update:tags', $event)"
    />
    <Button
      variant="ghost"
      size="iconSm"
      class="text-muted-foreground hover:text-destructive"
      :class="{ invisible: props.tags.length === 0 }"
      :title="`Clear ${props.field.label}`"
      @click="emit('clear')"
    >
      <Eraser class="size-3.5" />
    </Button>
    <NumberField
      :model-value="props.count"
      :min="0"
      :max="MAX_DICE_COUNT"
      :title="`Tags to roll (default: ${props.field.count})`"
      :aria-label="`Dice count for ${props.field.label}`"
      @update:model-value="emit('update:count', $event)"
    >
      <NumberFieldContent class="text-muted-foreground">
        <NumberFieldDecrement class="p-1.5" />
        <NumberFieldInput
          class="hover:border-input h-8 border-transparent text-xs tabular-nums shadow-none"
          :class="
            props.count === props.field.count
              ? 'text-foreground'
              : 'text-primary font-semibold'
          "
        />
        <NumberFieldIncrement class="p-1.5" />
      </NumberFieldContent>
    </NumberField>
    <Button
      variant="ghost"
      size="iconSm"
      :disabled="props.busy"
      :title="`Roll ${props.field.label}`"
      @click="emit('roll')"
    >
      <Dices class="size-3.5" />
    </Button>
  </div>
</template>
