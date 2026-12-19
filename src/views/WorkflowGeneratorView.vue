<script setup lang="ts">
import { Folder, History, Images, Loader2, Workflow } from '@lucide/vue';
import type { SplitterPanel } from 'reka-ui';
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import { toast } from 'vue-sonner';
import { useComfyUiWorkspace } from '@/composables/useComfyUiWorkspace';
import { useScrollMemory } from '@/composables/useScrollMemory';
import ModelSection from '@/components/template/ModelSection.vue';
import AdvancedSettingsSection from '@/components/template/AdvancedSettingsSection.vue';
import PromptSection from '@/components/template/PromptSection.vue';
import ImageInputSection from '@/components/template/ImageInputSection.vue';
import CharacterHelperSection from '@/components/template/CharacterHelperSection.vue';
import WDTaggerSection from '@/components/template/WDTaggerSection.vue';
import SamplerSection from '@/components/template/SamplerSection.vue';
import LoraChainSection from '@/components/template/LoraChainSection.vue';
import PostFxSection from '@/components/template/PostFxSection.vue';
import FaceDetailerSection from '@/components/template/FaceDetailerSection.vue';
import GenerationHistoryPanel from '@/components/template/GenerationHistoryPanel.vue';
import GenerationPreview from '@/components/template/GenerationPreview.vue';
import MossLayoutSection from '@/components/template/MossLayoutSection.vue';
import MossControlSection from '@/components/template/MossControlSection.vue';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup
} from '@/components/ui/resizable';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { useHistoryStore } from '../stores/historyStore';
import { useLauncherStore } from '../stores/launcherStore';
import { WORKFLOW_PROFILES, useWorkflowStore } from '../stores/workflowStore';
import type { WorkflowProfile } from '../types/workflow';

const workflowStore = useWorkflowStore();
const launcherStore = useLauncherStore();
const historyStore = useHistoryStore();
const router = useRouter();
const { pending, openSnapshot, finishSnapshot } = useComfyUiWorkspace();
const historyPanel =
  useTemplateRef<
    Pick<InstanceType<typeof SplitterPanel>, 'collapse' | 'expand'>
  >('historyPanel');
useScrollMemory('workflow', useTemplateRef('paramsScroll'));
const isHistoryHandleDragging = shallowRef(false);
const showHistoryHandle = computed(
  () => historyStore.isPanelOpen || isHistoryHandleDragging.value
);

watch([historyPanel, () => historyStore.isPanelOpen], async () => {
  await nextTick();
  if (historyStore.isPanelOpen) historyPanel.value?.expand();
  else historyPanel.value?.collapse();
});

function syncHistoryPanelSize(size: number, previousSize: number | undefined) {
  if (previousSize !== undefined) historyStore.isPanelOpen = size > 0;
}

const profileModel = computed({
  get: () => workflowStore.profile,
  set: (profile: WorkflowProfile) => {
    workflowStore.switchProfile(profile).catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : String(error));
    });
  }
});
const profileLabel = computed(
  () =>
    WORKFLOW_PROFILES.find(({ value }) => value === workflowStore.profile)
      ?.label
);

async function viewWorkflow() {
  let requestId: string | undefined;
  try {
    openSnapshot(
      workflowStore.getFullWorkflowState(),
      launcherStore.config.serverUrl
    );
    requestId = pending.value?.id;
    const failure = await router.push('/comfyui');
    if (failure && pending.value) finishSnapshot(pending.value.id);
  } catch (error) {
    if (requestId) finishSnapshot(requestId);
    toast.error(error instanceof Error ? error.message : String(error));
  }
}
</script>

<template>
  <div
    v-if="workflowStore.isLoaded"
    class="bg-background flex h-full flex-col overflow-hidden"
  >
    <!-- Top Studio Toolbar / Tab Strip -->
    <header
      class="border-border bg-card/60 @container flex h-10 shrink-0 items-center justify-between gap-3 border-b px-4 whitespace-nowrap backdrop-blur-xs select-none"
    >
      <!-- Left: Workspace Tab Strip -->
      <div class="flex shrink-0 items-center gap-2">
        <!-- Active Workspace Tab -->
        <div
          class="border-primary/30 bg-primary/10 text-primary inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-semibold shadow-xs"
        >
          <Images class="h-3 w-3" />
          <span>Generation Studio</span>
        </div>

        <Select v-model="profileModel">
          <SelectTrigger
            size="sm"
            aria-label="Model profile"
            title="Switch model profile"
            class="w-32 px-2 text-xs font-medium data-[size=sm]:h-6.5"
          >
            <SelectValue placeholder="Profile" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup class="max-h-40 overflow-y-auto">
              <SelectItem
                v-for="option in WORKFLOW_PROFILES"
                :key="option.value"
                :value="option.value"
                class="text-xs"
              >
                {{ option.label }}
              </SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>

        <!-- Session History Toggle Button -->
        <button
          type="button"
          title="Toggle Generation History Panel"
          :aria-expanded="historyStore.isPanelOpen"
          aria-controls="workflow-history-panel"
          class="border-border inline-flex h-6.5 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors"
          :class="
            historyStore.isPanelOpen
              ? 'border-primary/40 bg-primary/10 text-primary'
              : 'bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground'
          "
          @click="historyStore.isPanelOpen = !historyStore.isPanelOpen"
        >
          <History class="h-3 w-3" />
          <span>History</span>
          <span
            v-if="historyStore.items.length > 0"
            class="bg-primary/20 text-primary rounded px-1 font-mono text-xs font-bold"
          >
            {{ historyStore.items.length }}
          </span>
        </button>

        <!-- Output Folder Quick Button -->
        <button
          type="button"
          title="Open the current workflow in ComfyUI"
          :disabled="!!pending"
          class="border-border bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground inline-flex h-6.5 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          @click="viewWorkflow"
        >
          <Workflow class="h-3 w-3" />
          <span>View Workflow</span>
        </button>

        <button
          type="button"
          title="Open Output Folder"
          class="border-border bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground inline-flex h-6.5 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors"
          @click="launcherStore.openOutputFolder()"
        >
          <Folder class="h-3 w-3" />
          <span>Outputs</span>
        </button>
      </div>

      <!-- Right: Active Stats & Quick Meta -->
      <div class="hidden min-w-0 items-center gap-3 @4xl:flex">
        <div class="flex shrink-0 items-center gap-1.5 font-mono text-xs">
          <span class="text-muted-foreground">Active LoRAs:</span>
          <span class="text-primary font-semibold">
            {{ workflowStore.loras.filter((l) => l.enabled).length }}/{{
              workflowStore.loras.length
            }}
          </span>
        </div>

        <div class="bg-border h-3 w-px shrink-0" />

        <span
          class="text-muted-foreground min-w-0 truncate font-mono text-xs"
          :title="workflowStore.models.unetName"
        >
          {{ workflowStore.models.unetName || 'No model selected' }}
        </span>
      </div>
    </header>

    <ResizablePanelGroup
      id="workflow-generator-group"
      auto-save-id="workflow-generator-layout"
      direction="horizontal"
      class="workflow-panels min-h-0 w-full flex-1 overflow-hidden p-3"
    >
      <ResizablePanel
        id="workflow-params-panel"
        :order="1"
        :default-size="40"
        :min-size="25"
        :max-size="65"
        class="h-full min-h-0 min-w-0"
      >
        <div
          ref="paramsScroll"
          class="flex h-full flex-col gap-3 overflow-y-auto pr-2"
        >
          <!-- Section Header -->
          <div class="flex items-center justify-between pt-0.5 pb-1">
            <h2 class="text-primary text-xs font-bold tracking-wider uppercase">
              Generation Parameters
            </h2>
            <span class="text-muted-foreground font-mono text-xs">
              {{ profileLabel }}
            </span>
          </div>

          <!-- 1. Checkpoint & Model Architecture -->
          <section
            class="border-border bg-card hover:border-primary/40 flex flex-col gap-3 rounded-xl border p-3.5 shadow-2xs transition-colors"
          >
            <ModelSection />
          </section>

          <!-- Advanced Settings (AuraFlow Shift, CacheDiT, RenormCFG) -->
          <section
            class="border-border bg-card hover:border-primary/40 rounded-xl border p-1 shadow-2xs transition-colors"
          >
            <AdvancedSettingsSection />
          </section>

          <!-- 2. Prompts (Positive & Negative) -->
          <section
            class="border-border bg-card hover:border-primary/40 flex flex-col gap-3 rounded-xl border p-3.5 shadow-2xs transition-colors"
          >
            <PromptSection />
            <template
              v-if="
                workflowStore.profile === 'moss' &&
                workflowStore.imageInput.mode !== 'edit'
              "
            >
              <div class="border-border border-t pt-2">
                <MossLayoutSection />
              </div>
              <div class="border-border border-t pt-2">
                <MossControlSection />
              </div>
            </template>
            <div class="border-border border-t pt-2">
              <ImageInputSection />
            </div>
          </section>

          <!-- Character Helper -->
          <section
            class="border-border bg-card hover:border-primary/40 rounded-xl border p-1 shadow-2xs transition-colors"
          >
            <CharacterHelperSection />
          </section>

          <!-- 3. WD Tagger -->
          <section
            class="border-border bg-card hover:border-primary/40 flex flex-col gap-3 rounded-xl border p-3.5 shadow-2xs transition-colors"
          >
            <WDTaggerSection />
          </section>

          <!-- 4. Sampling & Canvas (including Seed & Variation) -->
          <section
            class="border-border bg-card hover:border-primary/40 flex flex-col gap-3 rounded-xl border p-3.5 shadow-2xs transition-colors"
          >
            <SamplerSection />
          </section>

          <!-- 5. LoRA Chain Stack -->
          <section
            class="border-border bg-card hover:border-primary/40 flex flex-col gap-3 rounded-xl border p-3.5 shadow-2xs transition-colors"
          >
            <LoraChainSection />
          </section>

          <!-- 7. Face Detailer -->
          <section
            class="border-border bg-card rounded-xl border p-3.5 shadow-2xs"
          >
            <FaceDetailerSection />
          </section>

          <!-- 8. PostFX & Upscaling -->
          <section
            class="border-border bg-card rounded-xl border p-1 shadow-2xs"
          >
            <PostFxSection />
          </section>
        </div>
      </ResizablePanel>

      <!-- Middle Resizable Divider Handle -->
      <ResizableHandle
        with-handle
        class="hover:bg-primary/50 mx-2 transition-colors"
      />

      <!-- Middle Column: Preview Viewport Panel -->
      <ResizablePanel
        id="workflow-preview-panel"
        :order="2"
        :default-size="47"
        :min-size="25"
        :max-size="75"
        class="h-full min-h-0 min-w-0"
      >
        <section
          class="border-border bg-card flex h-full min-h-0 w-full flex-col rounded-xl border p-3.5 shadow-2xs"
        >
          <GenerationPreview />
        </section>
      </ResizablePanel>

      <!-- History Resizable Divider Handle -->
      <ResizableHandle
        with-handle
        :disabled="!showHistoryHandle"
        :inert="!showHistoryHandle"
        class="history-handle hover:bg-primary/50 mx-2 shrink-0"
        :class="{ 'invisible mx-0 w-0': !showHistoryHandle }"
        @dragging="isHistoryHandleDragging = $event"
      />

      <ResizablePanel
        ref="historyPanel"
        id="workflow-history-panel"
        :order="3"
        :default-size="13"
        :min-size="8"
        :max-size="25"
        collapsible
        :inert="!historyStore.isPanelOpen"
        class="h-full min-h-0 min-w-0"
        @resize="syncHistoryPanelSize"
      >
        <section
          class="border-border bg-card flex h-full min-h-0 w-full flex-col rounded-xl border p-3 shadow-2xs"
        >
          <GenerationHistoryPanel />
        </section>
      </ResizablePanel>
    </ResizablePanelGroup>
  </div>
  <div
    v-else
    class="bg-background text-muted-foreground flex h-full items-center justify-center"
    role="status"
    aria-live="polite"
  >
    <Loader2 class="text-primary h-5 w-5 animate-spin" />
    <span class="ml-2 text-xs">Loading workspace…</span>
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .workflow-panels:not(:has(> [data-resize-handle-state='drag']))
    > :deep([data-panel]) {
    transition: flex-grow 220ms ease-in-out;
  }

  .history-handle {
    transition:
      width 220ms ease-in-out,
      margin-inline 220ms ease-in-out;
  }
}
</style>
