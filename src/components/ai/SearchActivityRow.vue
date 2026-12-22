<script setup lang="ts">
import { computed } from 'vue';
import { Library, Loader2, Search, X } from '@lucide/vue';
import type { ToolInvocation } from '@/types/ai';
import { describeSearchActivity } from '@/utils/searchActivity';

const props = defineProps<{ invocation: ToolInvocation }>();
const activity = computed(() => describeSearchActivity(props.invocation));
</script>

<template>
  <div v-if="activity" class="flex items-start gap-2 text-sm">
    <div
      class="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors duration-200"
      :class="
        invocation.result
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
          : invocation.state === 'rejected'
            ? 'border-muted bg-muted/40 text-muted-foreground'
            : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-400'
      "
    >
      <Transition
        mode="out-in"
        enter-active-class="transition duration-200 ease-out"
        enter-from-class="scale-75 opacity-0"
        leave-active-class="transition duration-100 ease-in"
        leave-to-class="scale-75 opacity-0"
      >
        <component
          :is="
            invocation.name === 'search_character_library' ? Library : Search
          "
          v-if="invocation.result"
          key="done"
          class="h-3 w-3"
        />
        <X
          v-else-if="invocation.state === 'rejected'"
          key="cancelled"
          class="h-3 w-3"
        />
        <Loader2 v-else key="searching" class="h-3 w-3 animate-spin" />
      </Transition>
    </div>
    <Transition
      mode="out-in"
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="translate-y-0.5 opacity-0"
      leave-active-class="transition duration-100 ease-in"
      leave-to-class="-translate-y-0.5 opacity-0"
    >
      <span
        :key="
          invocation.result
            ? 'done'
            : invocation.state === 'rejected'
              ? 'cancelled'
              : 'searching'
        "
        class="text-foreground min-w-0 font-medium wrap-anywhere"
      >
        {{ activity.label }}
        <template v-if="activity.subject">
          for
          <span class="text-primary">"{{ activity.subject }}"</span>
        </template>
        <span
          v-if="activity.outcome"
          class="text-muted-foreground ml-1 text-xs font-normal"
        >
          {{ activity.outcome }}
        </span>
      </span>
    </Transition>
  </div>
</template>
