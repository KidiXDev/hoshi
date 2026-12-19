<script setup lang="ts">
import { Copy, Pin } from '@lucide/vue';
import { useRouter } from 'vue-router';
import { toast } from 'vue-sonner';
import { useWikiPins } from '@/composables/useWikiPins';
import { wikiPath } from '@/services/danbooruWiki';

const props = defineProps<{ title: string; label: string; group?: string }>();
const router = useRouter();
const { isPinned, togglePin } = useWikiPins();

function copyTag() {
  void navigator.clipboard.writeText(props.title);
  toast.success(`Copied "${props.title}"`);
}

function pinTag() {
  toast.success(
    togglePin(props.title)
      ? `Pinned "${props.title}"`
      : `Unpinned "${props.title}"`
  );
}
</script>

<template>
  <div
    class="group border-border/60 bg-secondary/30 hover:bg-secondary/70 hover:border-primary/50 flex cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs transition-colors"
    :class="group ? 'py-2' : 'py-1.5'"
    @click="router.push(wikiPath(title))"
  >
    <span
      class="text-foreground group-hover:text-primary font-medium capitalize transition-colors"
    >
      {{ label }}
    </span>
    <span v-if="group" class="text-muted-foreground/70 truncate text-xs">
      {{ group }}
    </span>

    <div
      class="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100"
    >
      <button
        type="button"
        title="Copy tag"
        class="text-muted-foreground hover:text-foreground cursor-pointer p-0.5 transition-colors"
        @click.stop="copyTag"
      >
        <Copy class="size-3" />
      </button>
      <button
        type="button"
        :title="isPinned(title) ? 'Unpin' : 'Pin'"
        class="cursor-pointer p-0.5 transition-colors hover:text-amber-400"
        :class="isPinned(title) ? 'text-amber-400' : 'text-muted-foreground'"
        @click.stop="pinTag"
      >
        <Pin class="size-3" />
      </button>
    </div>
  </div>
</template>
