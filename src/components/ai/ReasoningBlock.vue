<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronRight, Sparkles } from '@lucide/vue';
import {
  MessageScrollerContent,
  MessageScrollerProvider,
  MessageScrollerViewport
} from '@/components/ui/message-scroller';

const props = defineProps<{
  text: string;
  active: boolean;
  openWhileActive?: boolean;
}>();

const choice = ref<boolean>();
const expanded = computed(
  () => choice.value ?? (props.openWhileActive && props.active)
);
</script>

<template>
  <div class="text-sm">
    <button
      type="button"
      class="text-muted-foreground hover:text-foreground flex w-full cursor-pointer items-center justify-between gap-2 transition-colors"
      @click="choice = !expanded"
      :aria-expanded="expanded"
    >
      <div class="flex items-center gap-1.5 font-medium">
        <Sparkles
          class="text-primary h-3 w-3"
          :class="{
            'animate-pulse': active
          }"
        />
        <span>{{ active ? 'Thinking' : 'Thought' }}</span>
        <span v-if="active" class="animate-text-shimmer font-mono text-xs">
          pondering...
        </span>
      </div>
      <div class="flex items-center gap-1 text-xs">
        <span>{{ expanded ? 'Hide' : 'Show' }}</span>
        <ChevronRight
          class="h-3 w-3 transition-transform"
          :class="{
            'rotate-90': expanded
          }"
        />
      </div>
    </button>
    <MessageScrollerProvider v-if="expanded" :auto-scroll="true">
      <MessageScrollerViewport
        aria-label="Thinking details"
        class="border-border/20 text-muted-foreground mt-2 h-auto max-h-48 border-t pt-2 font-mono text-xs leading-relaxed select-text"
      >
        <MessageScrollerContent class="min-h-0 gap-0">
          <div class="whitespace-pre-wrap">
            {{ text }}
          </div>
        </MessageScrollerContent>
      </MessageScrollerViewport>
    </MessageScrollerProvider>
  </div>
</template>
