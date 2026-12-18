<script setup lang="ts">
import type { LogEntry } from '../../types/launcher';
import type { LogLevel } from '../../utils/logFormatter';

defineProps<{ log: LogEntry }>();

const BADGE_CLASS: Record<LogLevel, string> = {
  stdout: 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  info: 'border border-sky-500/30 bg-sky-500/10 text-sky-400',
  warn: 'border border-amber-500/30 bg-amber-500/10 text-amber-400',
  error: 'border border-rose-500/30 bg-rose-500/10 text-rose-400',
  system: 'border-primary/30 bg-primary/10 text-primary border'
};

const TEXT_CLASS: Record<LogLevel, string> = {
  stdout: '',
  info: '',
  warn: 'text-amber-300',
  error: 'text-destructive font-semibold',
  system: 'text-primary font-semibold'
};
</script>

<template>
  <div
    class="border-border/20 hover:bg-muted/40 flex items-start gap-2 border-b py-0.5"
  >
    <span class="text-muted-foreground shrink-0 pt-0.5 text-xs">
      {{ log.time }}
    </span>
    <span
      class="shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold uppercase"
      :class="BADGE_CLASS[log.level]"
    >
      {{ log.level }}
    </span>
    <span class="text-foreground flex-1 break-all whitespace-pre-wrap">
      <span
        v-for="(span, spanIndex) in log.spans"
        :key="spanIndex"
        :class="span.className || TEXT_CLASS[log.level]"
        >{{ span.text }}</span
      >
    </span>
  </div>
</template>
