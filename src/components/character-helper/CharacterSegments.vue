<script setup lang="ts" generic="T extends string">
defineProps<{
  options: Array<{ value: T; label: string; title?: string }>;
  label: string;
}>();

const model = defineModel<T | null>({ required: true });
</script>

<template>
  <div
    role="group"
    :aria-label="label"
    class="bg-background flex items-center gap-0.5 rounded-lg p-0.5"
  >
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="focus-visible:ring-ring rounded-md px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2"
      :class="
        model === option.value
          ? 'bg-primary/15 text-primary'
          : 'text-muted-foreground hover:text-foreground'
      "
      :aria-pressed="model === option.value"
      :title="option.title"
      @click="model = option.value"
    >
      {{ option.label }}
    </button>
  </div>
</template>
