<script setup lang="ts">
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

defineProps<{ src: string }>();
const checked = defineModel<boolean>({ required: true });
</script>

<template>
  <Label
    class="border-border hover:border-primary/60 flex cursor-pointer items-center gap-3 rounded-lg border p-2.5 transition-colors"
    :class="checked && 'border-primary bg-primary/10'"
  >
    <Checkbox v-model="checked" />
    <img
      :src="src"
      alt="Current image"
      class="h-16 w-12 shrink-0 rounded object-cover"
    />
    <span class="text-foreground text-xs font-bold">
      Use current image as thumbnail
    </span>
  </Label>
</template>
