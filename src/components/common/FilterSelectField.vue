<script setup lang="ts">
import FilterField from '@/components/common/FilterField.vue';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';

defineProps<{ label: string; allLabel: string; options: readonly string[] }>();
const value = defineModel<string>({ required: true });
</script>

<template>
  <FilterField :label="label">
    <Select v-model="value">
      <SelectTrigger class="w-full text-xs">
        <SelectValue :placeholder="label" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup class="max-h-40 overflow-y-auto">
          <SelectItem value="all">{{ allLabel }}</SelectItem>
          <SelectItem v-for="option in options" :key="option" :value="option">
            {{ option }}
          </SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  </FilterField>
</template>
