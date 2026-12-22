<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
  ArrowRight,
  Check,
  Copy,
  Loader2,
  Sparkles,
  Square,
  Wand2
} from '@lucide/vue';
import { isStepCount, streamText } from 'ai';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  buildEditorSystemPrompt,
  buildEnhancerSystemPrompt,
  buildEnhancerUserPrompt,
  buildPromptStudioContext,
  ENHANCE_PRESETS
} from '../../data/aiPrompts';
import {
  cutOffMessage,
  getLanguageModel,
  isProfileConfigured,
  missingConfigMessage,
  profileInstructions,
  samplingOptions
} from '../../services/aiService';
import { characterResearchTools } from '../../services/characterResearchTools';
import { useAiStore } from '../../stores/aiStore';
import { useWorkflowStore } from '../../stores/workflowStore';
import type { ToolInvocation, ToolName } from '@/types/ai';
import { mossLayoutToDraft } from '@/utils/mossLayout';
import { diffPrompts } from '@/utils/promptDiff';
import ReasoningBlock from '@/components/ai/ReasoningBlock.vue';
import SearchActivityRow from '@/components/ai/SearchActivityRow.vue';
import AiModelSelector from '@/components/common/AiModelSelector.vue';
import AiReasoningSelector from '@/components/common/AiReasoningSelector.vue';

interface Props {
  open: boolean;
  originalPrompt: string;
  target?: 'positive' | 'negative';
}

const props = withDefaults(defineProps<Props>(), {
  target: 'positive'
});

const emit = defineEmits<{
  (e: 'update:open', val: boolean): void;
  (
    e: 'apply',
    payload: {
      mode: 'replace' | 'append';
      text: string;
      target: 'positive' | 'negative';
    }
  ): void;
}>();

const aiStore = useAiStore();
const workflowStore = useWorkflowStore();

const dialogMode = ref<'enhance' | 'edit'>('enhance');
const editInstruction = ref('');
const resultView = ref<'diff' | 'text'>('diff');
const lookups = ref<ToolInvocation[]>([]);
const reasoning = ref('');
const isReasoning = ref(false);
const selectedStyle = ref<string>('refine');
const styleContext = ref('');
const customInstruction = ref('');
const enhancedPrompt = ref('');
const isStreaming = ref(false);
const errorMsg = ref('');
const copied = ref(false);
let abortController: AbortController | null = null;

const currentPresets = computed(
  () => ENHANCE_PRESETS[workflowStore.profile][props.target]
);

function selectValidStyle(reset = false) {
  const presets = currentPresets.value;
  if (
    reset ||
    (selectedStyle.value !== 'custom' &&
      !presets.some((p) => p.id === selectedStyle.value))
  ) {
    selectedStyle.value = presets[0].id;
  }
}

function clearResult() {
  enhancedPrompt.value = '';
  errorMsg.value = '';
  lookups.value = [];
  reasoning.value = '';
  isReasoning.value = false;
}

watch(currentPresets, () => {
  stopEnhancement();
  clearResult();
  selectValidStyle();
});

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      clearResult();
      copied.value = false;
      selectValidStyle(props.target === 'positive');
    } else {
      stopEnhancement();
    }
  }
);

const enhancer = computed(() => aiStore.taskTarget('enhancer'));
const isEditMode = computed(() => dialogMode.value === 'edit');
const isCustomMode = computed(() => selectedStyle.value === 'custom');
const canRun = computed(
  () =>
    !isStreaming.value &&
    (isEditMode.value
      ? !!editInstruction.value.trim()
      : !isCustomMode.value || !!customInstruction.value.trim())
);
const canApply = computed(
  () => !!enhancedPrompt.value.trim() && !isStreaming.value && !errorMsg.value
);

const DIFF_STYLES = {
  same: { tag: 'span', class: '' },
  removed: {
    tag: 'del',
    class: 'bg-destructive/15 text-destructive mr-1 rounded-xs'
  },
  added: {
    tag: 'ins',
    class: 'rounded-xs bg-emerald-500/15 text-emerald-500 no-underline'
  }
};
const hasDiff = computed(
  () => isEditMode.value && !isStreaming.value && !!enhancedPrompt.value.trim()
);
const diffParts = computed(() =>
  hasDiff.value ? diffPrompts(props.originalPrompt, enhancedPrompt.value) : []
);
const isUnchanged = computed(
  () => hasDiff.value && diffParts.value.every((part) => part.kind === 'same')
);

function stopEnhancement() {
  if (abortController) {
    abortController.abort();
    abortController = null;
  }
  if (isStreaming.value)
    errorMsg.value = 'Enhancement stopped. Run it again before applying.';
  rejectOpenLookups();
  isStreaming.value = false;
}

onBeforeUnmount(stopEnhancement);

function rejectOpenLookups() {
  for (const lookup of lookups.value) {
    if (lookup.result === undefined) lookup.state = 'rejected';
  }
}

async function runEnhance() {
  if (!canRun.value) return;
  const { profile, modelId, modelInfo } = enhancer.value;
  if (!isProfileConfigured(profile)) {
    errorMsg.value = missingConfigMessage(profile);
    return;
  }

  clearResult();
  isStreaming.value = true;
  const controller = new AbortController();
  abortController = controller;

  const isPositive = props.target === 'positive';
  const presets = currentPresets.value;
  const activePreset =
    presets.find((p) => p.id === selectedStyle.value) || presets[0];
  const isEdit = isEditMode.value;
  const usesPreset = !isEdit && !isCustomMode.value;
  const operation = isEdit
    ? editInstruction.value
    : usesPreset
      ? activePreset.instruction
      : customInstruction.value;

  const sceneLayout =
    !isPositive && workflowStore.profile === 'moss'
      ? mossLayoutToDraft(workflowStore)
      : null;
  const userPrompt = buildEnhancerUserPrompt(
    isPositive,
    props.originalPrompt,
    operation,
    usesPreset ? customInstruction.value : undefined,
    usesPreset ? styleContext.value : undefined,
    sceneLayout ? JSON.stringify(sceneLayout) : workflowStore.positivePrompt
  );

  const buildSystemPrompt = isEdit
    ? buildEditorSystemPrompt
    : buildEnhancerSystemPrompt;
  const maxSteps = Math.max(2, aiStore.config.maxToolSteps);

  try {
    const result = streamText({
      model: getLanguageModel(profile, modelId, modelInfo),
      system: buildSystemPrompt(
        profileInstructions(aiStore.config, workflowStore.profile).enhancer,
        workflowStore.profile,
        buildPromptStudioContext(workflowStore)
      ),
      prompt: userPrompt,
      ...(isEdit
        ? {
            tools: characterResearchTools,
            stopWhen: isStepCount(maxSteps),
            prepareStep: ({ stepNumber }: { stepNumber: number }) =>
              stepNumber === maxSteps - 1 ? { toolChoice: 'none' as const } : {}
          }
        : {}),
      ...samplingOptions(profile),
      abortSignal: controller.signal,
      onError: ({ error }) => {
        if (controller.signal.aborted) return;
        errorMsg.value = error instanceof Error ? error.message : String(error);
      }
    });

    for await (const part of result.fullStream) {
      if (controller.signal.aborted) return;
      isReasoning.value = part.type === 'reasoning-delta';
      if (part.type === 'reasoning-start') {
        if (reasoning.value) reasoning.value += '\n\n';
      } else if (part.type === 'reasoning-delta') {
        reasoning.value += part.text;
      } else if (part.type === 'start-step') {
        enhancedPrompt.value = '';
      } else if (part.type === 'text-delta') {
        enhancedPrompt.value += part.text;
      } else if (part.type === 'tool-call') {
        lookups.value.push({
          id: part.toolCallId,
          name: part.toolName as ToolName,
          args: part.input as Record<string, unknown>,
          state: 'pending',
          timestamp: Date.now()
        });
      } else if (part.type === 'tool-result' || part.type === 'tool-error') {
        const lookup = lookups.value.find(({ id }) => id === part.toolCallId);
        if (lookup && part.type === 'tool-result') lookup.result = part.output;
        else if (lookup) lookup.state = 'rejected';
      }
    }
    const finishReason = await result.finishReason;
    if (controller.signal.aborted) return;
    if (finishReason === 'length') {
      errorMsg.value = cutOffMessage(profile.maxOutputTokens);
    }
  } catch (err: unknown) {
    if (controller.signal.aborted) return;
    errorMsg.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (abortController === controller) {
      rejectOpenLookups();
      isStreaming.value = false;
      abortController = null;
    }
  }
}

function handleApply(mode: 'replace' | 'append') {
  if (!canApply.value) return;
  emit('apply', {
    mode,
    text: enhancedPrompt.value.trim(),
    target: props.target
  });
  emit('update:open', false);
}

async function copyEnhanced() {
  if (!enhancedPrompt.value) return;
  try {
    await navigator.clipboard.writeText(enhancedPrompt.value);
    copied.value = true;
    setTimeout(() => {
      copied.value = false;
    }, 2000);
  } catch (err) {
    console.error('Failed to copy to clipboard:', err);
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="(val) => emit('update:open', val)">
    <DialogContent
      class="border-border bg-card flex h-[85vh] w-full max-w-[min(64rem,calc(100vw-2rem))] min-w-[70vw] flex-col gap-0 overflow-hidden p-0 shadow-2xl"
    >
      <!-- Header -->
      <DialogHeader
        class="border-border bg-background/50 flex shrink-0 flex-row items-center justify-between border-b px-5 py-3.5"
      >
        <div class="flex items-center gap-2.5">
          <div
            class="bg-primary/10 text-primary border-primary/20 flex h-8 w-8 items-center justify-center rounded-lg border"
          >
            <Sparkles class="h-4 w-4" />
          </div>
          <div>
            <DialogTitle
              class="text-foreground text-sm font-bold tracking-tight"
            >
              AI Prompt Enhancer
            </DialogTitle>
            <DialogDescription class="text-muted-foreground text-xs">
              Rewrite the {{ target }} prompt with a preset or your own
              instruction
            </DialogDescription>
          </div>
        </div>

        <DialogCloseButton />
      </DialogHeader>

      <!-- Body: sidebar controls + result pane -->
      <div class="flex min-h-0 flex-1">
        <!-- Sidebar -->
        <div
          class="border-border bg-background/40 flex w-72 shrink-0 flex-col border-r"
        >
          <ScrollArea class="min-h-0 flex-1">
            <div class="flex flex-col gap-4 p-4">
              <!-- Mode -->
              <ToggleGroup
                :model-value="dialogMode"
                type="single"
                variant="outline"
                aria-label="Enhancer mode"
                :disabled="isStreaming"
                class="border-border bg-muted/60 h-8 w-full rounded-md border p-0.5"
                @update:model-value="
                  (val) => {
                    if (val) dialogMode = val as 'enhance' | 'edit';
                  }
                "
              >
                <ToggleGroupItem
                  value="enhance"
                  class="data-[state=on]:bg-background data-[state=on]:text-foreground h-7 flex-1 px-2.5 text-xs data-[state=on]:shadow-xs"
                >
                  Enhance
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="edit"
                  class="data-[state=on]:bg-background data-[state=on]:text-foreground h-7 flex-1 px-2.5 text-xs data-[state=on]:shadow-xs"
                >
                  Edit
                </ToggleGroupItem>
              </ToggleGroup>

              <div v-if="isEditMode" class="flex flex-col gap-1.5">
                <Label
                  for="enhancer-edit-instruction"
                  class="text-muted-foreground text-xs font-bold tracking-wider uppercase"
                >
                  Edit instruction
                </Label>
                <Textarea
                  id="enhancer-edit-instruction"
                  v-model="editInstruction"
                  placeholder="Change the background into a tropical beach"
                  rows="4"
                  class="bg-background/80 max-h-60 min-h-24 resize-y"
                  @keydown.ctrl.enter.prevent="runEnhance"
                />
              </div>

              <!-- Presets -->
              <div v-if="!isEditMode" class="flex flex-col gap-1.5">
                <Label
                  class="text-muted-foreground text-xs font-bold tracking-wider uppercase"
                >
                  Enhancement style
                </Label>
                <button
                  v-for="preset in currentPresets"
                  :key="preset.id"
                  type="button"
                  :title="preset.desc"
                  class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors"
                  :class="
                    selectedStyle === preset.id
                      ? 'border-primary bg-primary/5 ring-primary/20 ring-1'
                      : 'border-border bg-card hover:border-primary/40 hover:bg-accent/40'
                  "
                  @click="selectedStyle = preset.id"
                >
                  <Wand2
                    class="h-3.5 w-3.5 shrink-0"
                    :class="
                      selectedStyle === preset.id
                        ? 'text-primary'
                        : 'text-muted-foreground'
                    "
                  />
                  <span class="text-foreground truncate text-xs font-semibold">
                    {{ preset.label }}
                  </span>
                </button>

                <button
                  type="button"
                  title="Apply a single instruction of your own"
                  class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-dashed px-2.5 py-1.5 text-left transition-colors"
                  :class="
                    isCustomMode
                      ? 'border-primary bg-primary/5 ring-primary/20 ring-1'
                      : 'border-border bg-card hover:border-primary/40 hover:bg-accent/40'
                  "
                  @click="selectedStyle = 'custom'"
                >
                  <Wand2
                    class="h-3.5 w-3.5 shrink-0"
                    :class="
                      isCustomMode ? 'text-primary' : 'text-muted-foreground'
                    "
                  />
                  <span class="text-foreground truncate text-xs font-semibold">
                    Custom
                  </span>
                </button>
              </div>

              <!-- Inputs -->
              <div v-if="!isEditMode" class="flex flex-col gap-3">
                <div v-if="!isCustomMode" class="flex flex-col gap-1.5">
                  <Label
                    class="text-muted-foreground text-xs font-bold tracking-wider uppercase"
                  >
                    Theme / universe
                    <span class="font-normal normal-case opacity-70">
                      (optional)
                    </span>
                  </Label>
                  <Textarea
                    v-model="styleContext"
                    placeholder="Enter theme or universe..."
                    rows="2"
                    class="bg-background/80 max-h-40 min-h-20 resize-y text-xs"
                    @keydown.ctrl.enter.prevent="runEnhance"
                  />
                </div>

                <div class="flex flex-col gap-1.5">
                  <Label
                    class="text-muted-foreground text-xs font-bold tracking-wider uppercase"
                  >
                    {{ isCustomMode ? 'Instruction' : 'Extra instruction' }}
                    <span
                      v-if="!isCustomMode"
                      class="font-normal normal-case opacity-70"
                    >
                      (optional)
                    </span>
                  </Label>
                  <Textarea
                    v-model="customInstruction"
                    :placeholder="
                      isCustomMode
                        ? 'Enter your instruction...'
                        : 'Enter extra instructions...'
                    "
                    :rows="isCustomMode ? 4 : 3"
                    class="bg-background/80 max-h-40 min-h-20 resize-y"
                    @keydown.ctrl.enter.prevent="runEnhance"
                  />
                </div>
              </div>
            </div>
          </ScrollArea>

          <!-- Run -->
          <div class="border-border flex shrink-0 gap-2 border-t p-3">
            <Button
              v-if="isStreaming"
              type="button"
              variant="outline"
              size="sm"
              class="text-destructive hover:bg-destructive/10 gap-1.5"
              @click="stopEnhancement"
            >
              <Square class="h-3 w-3 fill-current" />
              Stop
            </Button>
            <Button
              type="button"
              size="sm"
              :disabled="!canRun"
              class="flex-1 gap-1.5"
              @click="runEnhance"
            >
              <Loader2 v-if="isStreaming" class="h-3.5 w-3.5 animate-spin" />
              <Sparkles v-else class="h-3.5 w-3.5" />
              <template v-if="isEditMode">
                {{ isStreaming ? 'Editing...' : 'Edit prompt' }}
              </template>
              <template v-else>
                {{ isStreaming ? 'Enhancing...' : 'Enhance prompt' }}
              </template>
            </Button>
          </div>
        </div>

        <!-- Result pane -->
        <div class="flex min-w-0 flex-1 flex-col gap-3 p-4">
          <div
            v-if="errorMsg"
            class="bg-destructive/10 border-destructive/20 text-destructive shrink-0 rounded-lg border px-3 py-2 text-xs"
          >
            {{ errorMsg }}
          </div>

          <!-- Original -->
          <div
            class="border-border bg-muted/20 flex max-h-[30%] shrink-0 flex-col overflow-hidden rounded-xl border"
          >
            <div
              class="border-border bg-card/60 flex items-center justify-between border-b px-3 py-1.5"
            >
              <span
                class="text-muted-foreground text-xs font-bold tracking-wider uppercase"
              >
                Original
              </span>
              <span class="text-muted-foreground font-mono text-xs">
                {{ originalPrompt.length }} chars
              </span>
            </div>
            <div
              class="text-foreground/80 min-h-0 overflow-y-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap select-text"
            >
              {{ originalPrompt || '(Empty prompt)' }}
            </div>
          </div>

          <!-- Reasoning -->
          <ReasoningBlock
            v-if="reasoning.trim()"
            class="shrink-0"
            :text="reasoning"
            :active="isReasoning && isStreaming"
            open-while-active
          />

          <!-- Lookups -->
          <div
            v-if="lookups.length > 0"
            class="flex max-h-[25%] shrink-0 flex-col gap-1.5 overflow-y-auto"
          >
            <SearchActivityRow
              v-for="lookup in lookups"
              :key="lookup.id"
              :invocation="lookup"
            />
          </div>

          <!-- Enhanced -->
          <div
            class="border-border bg-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border"
            :class="{ 'border-primary/40': isStreaming }"
          >
            <div
              class="border-border bg-primary/5 flex items-center justify-between border-b px-3 py-1.5"
            >
              <div class="flex items-center gap-1.5">
                <Sparkles class="text-primary h-3.5 w-3.5" />
                <span
                  class="text-primary text-xs font-bold tracking-wider uppercase"
                >
                  {{ isEditMode ? 'Edited' : 'Enhanced' }}
                </span>
              </div>
              <div class="flex items-center gap-2">
                <span
                  v-if="isUnchanged"
                  class="text-muted-foreground text-xs font-medium"
                >
                  No changes
                </span>
                <ToggleGroup
                  v-else-if="hasDiff"
                  :model-value="resultView"
                  type="single"
                  variant="outline"
                  aria-label="Result view"
                  class="border-border bg-muted/60 h-6 rounded-md border p-px"
                  @update:model-value="
                    (val) => {
                      if (val) resultView = val as 'diff' | 'text';
                    }
                  "
                >
                  <ToggleGroupItem
                    value="diff"
                    class="data-[state=on]:bg-background data-[state=on]:text-foreground h-5 px-2 text-xs data-[state=on]:shadow-xs"
                  >
                    Diff
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="text"
                    class="data-[state=on]:bg-background data-[state=on]:text-foreground h-5 px-2 text-xs data-[state=on]:shadow-xs"
                  >
                    Text
                  </ToggleGroupItem>
                </ToggleGroup>
                <span class="text-muted-foreground font-mono text-xs">
                  {{ enhancedPrompt.length }} chars
                </span>
                <Button
                  v-if="enhancedPrompt"
                  variant="ghost"
                  size="iconXs"
                  class="text-muted-foreground hover:text-foreground"
                  title="Copy to clipboard"
                  @click="copyEnhanced"
                >
                  <Check v-if="copied" class="text-emerald-500" />
                  <Copy v-else />
                </Button>
              </div>
            </div>

            <div
              v-if="hasDiff && resultView === 'diff'"
              class="min-h-0 flex-1 overflow-y-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap select-text"
            >
              <component
                :is="DIFF_STYLES[part.kind].tag"
                v-for="(part, index) in diffParts"
                :key="index"
                :class="DIFF_STYLES[part.kind].class"
                >{{ part.text }}</component
              >
            </div>
            <div
              v-else-if="enhancedPrompt"
              class="min-h-0 flex-1 overflow-y-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap select-text"
            >
              {{ enhancedPrompt
              }}<span
                v-if="isStreaming"
                class="bg-primary ml-0.5 inline-block h-3 w-1.5 animate-pulse align-middle"
              />
            </div>
            <div
              v-else
              class="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
            >
              <div
                class="bg-muted flex h-12 w-12 items-center justify-center rounded-full"
              >
                <Loader2
                  v-if="isStreaming"
                  class="text-primary h-5 w-5 animate-spin"
                />
                <Sparkles v-else class="h-5 w-5 opacity-40" />
              </div>
              <span class="text-foreground text-xs font-semibold">
                {{ isStreaming ? 'Generating...' : 'Nothing generated yet' }}
              </span>
              <p v-if="!isStreaming && !isEditMode" class="max-w-xs text-xs">
                Pick a style on the left and press
                <span class="text-foreground font-medium">Enhance prompt</span>.
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- Footer -->
      <div
        class="border-border bg-muted/40 flex shrink-0 items-center justify-between gap-3 border-t px-4 py-2.5"
      >
        <div class="flex min-w-0 items-center gap-1.5">
          <AiModelSelector
            compact
            :disabled="isStreaming"
            :profile-id="enhancer.profile.id"
            :model-value="enhancer.modelId"
            @change="aiStore.setTaskModel('enhancer', $event)"
          />
          <AiReasoningSelector
            compact
            :disabled="isStreaming"
            :profile-id="enhancer.profile.id"
            :model-id="enhancer.modelId"
          />
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            @click="emit('update:open', false)"
          >
            Close
          </Button>
          <Button
            v-if="!isEditMode"
            type="button"
            variant="outline"
            size="sm"
            :disabled="!canApply"
            @click="handleApply('append')"
          >
            Append
          </Button>
          <Button
            type="button"
            size="sm"
            :disabled="!canApply"
            class="gap-1.5"
            @click="handleApply('replace')"
          >
            <ArrowRight class="h-3.5 w-3.5" />
            Replace {{ target }}
          </Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>
