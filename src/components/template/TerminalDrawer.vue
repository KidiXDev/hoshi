<script setup lang="ts">
import { computed, ref } from 'vue';
import { useLocalStorage } from '@vueuse/core';
import { ArrowDown, Copy, Pause, Terminal, Trash2 } from '@lucide/vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  MessageScrollerContent,
  MessageScrollerViewport
} from '@/components/ui/message-scroller';
import { provideMessageScroller } from '@/components/ui/message-scroller/useMessageScroller';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useLauncherStore } from '../../stores/launcherStore';
import type { LogStreamFilter } from '../../types/launcher';
import { useLogView } from '../../composables/useLogView';
import LogLine from '../common/LogLine.vue';

const launcherStore = useLauncherStore();
const autoScroll = ref(true);
const { context: terminalScroll } = provideMessageScroller({
  get autoScroll() {
    return autoScroll.value;
  }
});
const isFollowing = computed(
  () => autoScroll.value && !terminalScroll.scrollable.value.end
);
const { filterText, streamFilter, filteredLogs, copyAllLogs } = useLogView(
  () => launcherStore.isTerminalOpen
);

// Toggle buttons live outside the sheet; without this the outside-pointerdown
// dismiss closes it and the button's click immediately reopens it.
function ignoreToggleButton(event: CustomEvent<{ originalEvent: Event }>) {
  const target = event.detail.originalEvent.target as Element | null;
  if (target?.closest('[data-terminal-toggle]')) event.preventDefault();
}

// Resizable height
const MIN_HEIGHT = 160;
const DEFAULT_HEIGHT_RATIO = 0.45;
const drawerHeight = useLocalStorage('terminal-drawer-height', 0);
const drawerStyle = computed(() => ({
  height: drawerHeight.value
    ? `${drawerHeight.value}px`
    : `${DEFAULT_HEIGHT_RATIO * 100}vh`
}));

function resizeBy(delta: number) {
  const current =
    drawerHeight.value || window.innerHeight * DEFAULT_HEIGHT_RATIO;
  setDrawerHeight(current + delta);
}

function setDrawerHeight(height: number) {
  drawerHeight.value = Math.round(
    Math.min(Math.max(height, MIN_HEIGHT), window.innerHeight * 0.85)
  );
}

function resizeToPointer(move: PointerEvent) {
  setDrawerHeight(window.innerHeight - move.clientY);
}

function startResize(event: PointerEvent) {
  event.preventDefault();
  const handle = event.currentTarget as HTMLElement;
  handle.setPointerCapture(event.pointerId);
  handle.addEventListener('pointermove', resizeToPointer);
  handle.addEventListener(
    'lostpointercapture',
    () => handle.removeEventListener('pointermove', resizeToPointer),
    { once: true }
  );
}

function toggleAutoScroll() {
  autoScroll.value = !isFollowing.value;
  if (autoScroll.value) terminalScroll.scrollToEnd();
}
</script>

<template>
  <Sheet v-model:open="launcherStore.isTerminalOpen">
    <SheetContent
      side="bottom"
      class="border-border bg-sidebar text-foreground flex max-h-[85vh] min-h-40 flex-col gap-0 border-t p-0"
      :style="drawerStyle"
      @interact-outside="ignoreToggleButton"
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize terminal"
        tabindex="0"
        title="Drag to resize"
        class="group focus-visible:outline-primary absolute inset-x-0 -top-1 z-10 flex h-2.5 cursor-row-resize touch-none justify-center outline-none focus-visible:outline-1"
        @pointerdown="startResize"
        @keydown.up.prevent="resizeBy(24)"
        @keydown.down.prevent="resizeBy(-24)"
      >
        <div
          class="bg-border group-hover:bg-primary/70 group-focus-visible:bg-primary/70 mt-1 h-1 w-12 rounded-full transition-colors"
        />
      </div>

      <SheetHeader class="border-border shrink-0 border-b px-4 py-2.5">
        <div class="flex items-center justify-between pr-6">
          <div class="flex items-center gap-3">
            <div class="flex items-center gap-2">
              <Terminal class="text-primary h-4 w-4" />
              <SheetTitle class="text-foreground text-xs font-bold">
                Terminal Logs
              </SheetTitle>
            </div>

            <Badge
              :variant="
                launcherStore.processStatus === 'running'
                  ? 'default'
                  : launcherStore.processStatus === 'starting'
                    ? 'secondary'
                    : 'outline'
              "
              class="text-xs"
            >
              {{ launcherStore.processStatus.toUpperCase() }}
            </Badge>
          </div>

          <div class="flex items-center gap-2">
            <!-- Filter Search -->
            <Input
              v-model="filterText"
              placeholder="Search logs..."
              class="border-border bg-secondary text-foreground h-7 w-36 px-2 py-0.5 text-xs"
            />

            <!-- Stream Type Filter -->
            <ToggleGroup
              type="single"
              :model-value="streamFilter"
              class="gap-1"
              @update:model-value="
                (val: any) => {
                  if (val) streamFilter = val as LogStreamFilter;
                }
              "
            >
              <ToggleGroupItem
                value="all"
                size="sm"
                class="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground h-6 px-2 text-xs"
              >
                All
              </ToggleGroupItem>
              <ToggleGroupItem
                value="stdout"
                size="sm"
                class="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground h-6 px-2 text-xs"
              >
                Out
              </ToggleGroupItem>
              <ToggleGroupItem
                value="stderr"
                size="sm"
                class="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground h-6 px-2 text-xs"
              >
                Err
              </ToggleGroupItem>
              <ToggleGroupItem
                value="system"
                size="sm"
                class="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground h-6 px-2 text-xs"
              >
                Sys
              </ToggleGroupItem>
            </ToggleGroup>

            <!-- Auto-scroll toggle -->
            <Button
              size="iconSm"
              variant="ghost"
              :class="isFollowing ? 'text-primary' : 'text-muted-foreground'"
              :title="isFollowing ? 'Pause auto-scroll' : 'Follow latest logs'"
              :aria-label="
                isFollowing ? 'Pause auto-scroll' : 'Follow latest logs'
              "
              @click="toggleAutoScroll"
            >
              <ArrowDown v-if="isFollowing" class="h-3.5 w-3.5" />
              <Pause v-else class="h-3.5 w-3.5" />
            </Button>

            <!-- Copy All -->
            <Button
              size="iconSm"
              variant="ghost"
              title="Copy All Logs"
              class="text-muted-foreground hover:text-foreground"
              @click="copyAllLogs"
            >
              <Copy class="h-3.5 w-3.5" />
            </Button>

            <!-- Clear -->
            <Button
              size="iconSm"
              variant="ghost"
              title="Clear Logs"
              class="text-muted-foreground hover:text-destructive"
              @click="launcherStore.clearLogs"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </SheetHeader>

      <MessageScrollerViewport
        aria-label="Terminal logs"
        class="bg-background h-auto flex-1 p-3 font-mono text-xs leading-relaxed select-text"
      >
        <MessageScrollerContent class="gap-0">
          <div
            v-if="filteredLogs.length === 0"
            class="text-muted-foreground py-6 text-center italic"
          >
            No log output available. Start ComfyUI to see console logs.
          </div>

          <LogLine v-for="log in filteredLogs" :key="log.id" :log="log" />
        </MessageScrollerContent>
      </MessageScrollerViewport>
    </SheetContent>
  </Sheet>
</template>
