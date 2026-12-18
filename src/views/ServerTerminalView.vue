<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  ArrowDown,
  Code,
  Copy,
  Loader2,
  Pause,
  Play,
  RotateCw,
  Search,
  Square,
  Terminal,
  Trash2
} from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import PageLayout from '@/components/layout/PageLayout.vue';
import {
  MessageScrollerContent,
  MessageScrollerViewport
} from '@/components/ui/message-scroller';
import { provideMessageScroller } from '@/components/ui/message-scroller/useMessageScroller';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useComfyStore } from '../stores/comfyStore';
import { useLauncherStore } from '../stores/launcherStore';
import type { LogStreamFilter } from '../types/launcher';
import { useLogView } from '../composables/useLogView';
import LogLine from '@/components/common/LogLine.vue';

const launcherStore = useLauncherStore();
const comfyStore = useComfyStore();

const autoScroll = ref(true);
const { context: terminalScroll } = provideMessageScroller({
  get autoScroll() {
    return autoScroll.value;
  }
});
const isFollowing = computed(
  () => autoScroll.value && !terminalScroll.scrollable.value.end
);
const { filterText, streamFilter, filteredLogs, copyAllLogs } = useLogView();

function toggleAutoScroll() {
  autoScroll.value = !isFollowing.value;
  if (autoScroll.value) terminalScroll.scrollToEnd();
}
</script>

<template>
  <PageLayout
    title="ComfyUI Server & Terminal"
    :subtitle="launcherStore.config.serverUrl"
    header-class="bg-card h-12 px-5"
    content-class="flex flex-col overflow-hidden p-0"
    no-select
  >
    <template #icon>
      <Terminal class="h-4 w-4" />
    </template>
    <template #actions>
      <Button
        v-if="
          launcherStore.processStatus !== 'running' &&
          launcherStore.processStatus !== 'stopping'
        "
        size="sm"
        :disabled="launcherStore.processStatus === 'starting'"
        class="border border-emerald-600/30 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-500"
        @click="launcherStore.startServer"
      >
        <Loader2
          v-if="launcherStore.processStatus === 'starting'"
          class="h-3.5 w-3.5 animate-spin"
        />
        <Play v-else class="h-3.5 w-3.5" />
        <span>Start ComfyUI</span>
      </Button>

      <Button
        v-else-if="launcherStore.processStatus === 'running'"
        size="sm"
        variant="destructive"
        class="text-destructive-foreground px-3 py-1.5 text-xs font-semibold shadow-xs"
        @click="launcherStore.stopServer"
      >
        <Square class="h-3.5 w-3.5" />
        <span>Stop Server</span>
      </Button>

      <Button v-else size="sm" variant="destructive" disabled>
        <Loader2 class="h-3.5 w-3.5 animate-spin" />
        <span>Stopping...</span>
      </Button>

      <Button
        v-if="launcherStore.processStatus === 'running'"
        size="sm"
        variant="outline"
        class="border-border bg-secondary text-foreground hover:bg-accent text-xs"
        @click="launcherStore.restartServer"
      >
        <RotateCw class="h-3.5 w-3.5" />
        <span>Restart</span>
      </Button>

      <Button
        size="sm"
        variant="outline"
        :disabled="comfyStore.isChecking"
        class="border-border bg-secondary text-foreground hover:bg-accent text-xs"
        @click="comfyStore.fetchDiscovery"
      >
        <Loader2
          v-if="comfyStore.isChecking"
          class="h-3.5 w-3.5 animate-spin"
        />
        <RotateCw v-else class="h-3.5 w-3.5" />
        <span>Ping API</span>
      </Button>
    </template>

    <template #below-header>
      <!-- Terminal Toolbar -->
      <div
        class="border-border bg-card flex shrink-0 items-center justify-between border-b px-5 py-2"
      >
        <div class="flex items-center gap-3">
          <div class="relative w-64">
            <Search
              class="text-muted-foreground pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5"
            />
            <Input
              v-model="filterText"
              placeholder="Search terminal logs..."
              class="border-border bg-secondary text-foreground h-7 w-full py-1 pl-8 text-xs"
            />
          </div>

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
              Stdout
            </ToggleGroupItem>
            <ToggleGroupItem
              value="stderr"
              size="sm"
              class="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground h-6 px-2 text-xs"
            >
              Stderr
            </ToggleGroupItem>
            <ToggleGroupItem
              value="system"
              size="sm"
              class="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground h-6 px-2 text-xs"
            >
              System
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        <div class="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            :class="isFollowing ? 'text-primary' : 'text-muted-foreground'"
            class="text-xs"
            @click="toggleAutoScroll"
          >
            <ArrowDown v-if="isFollowing" class="h-3.5 w-3.5" />
            <Pause v-else class="h-3.5 w-3.5" />
            <span>{{
              isFollowing ? 'Auto-scroll ON' : 'Follow latest logs'
            }}</span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            class="text-muted-foreground hover:text-foreground text-xs"
            @click="copyAllLogs"
          >
            <Copy class="h-3.5 w-3.5" />
            <span>Copy</span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            class="text-muted-foreground hover:text-destructive text-xs"
            @click="launcherStore.clearLogs"
          >
            <Trash2 class="h-3.5 w-3.5" />
            <span>Clear</span>
          </Button>
        </div>
      </div>
    </template>

    <!-- Terminal Output Stream -->
    <MessageScrollerViewport
      aria-label="Terminal logs"
      class="bg-background h-auto flex-1 p-4 font-mono text-xs leading-relaxed select-text"
    >
      <MessageScrollerContent class="gap-0">
        <div
          v-if="filteredLogs.length === 0"
          class="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 italic"
        >
          <Code class="text-muted-foreground/40 h-8 w-8" />
          <p>
            No terminal output. Click "Start ComfyUI" above to launch the
            server.
          </p>
        </div>

        <LogLine v-for="log in filteredLogs" :key="log.id" :log="log" />
      </MessageScrollerContent>
    </MessageScrollerViewport>
  </PageLayout>
</template>
