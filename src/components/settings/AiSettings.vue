<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  Copy,
  ExternalLink,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Wifi
} from '@lucide/vue';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  AI_PROVIDERS,
  DEFAULT_COMPATIBLE_BASE_URL,
  DEFAULT_AI_PROFILE,
  PROFILE_INSTRUCTION_KEYS,
  testProfileConnection
} from '@/services/aiService';
import { useAiStore } from '@/stores/aiStore';
import { WORKFLOW_PROFILES, useWorkflowStore } from '@/stores/workflowStore';
import type { AiProfile, AiProviderKind, AiTask } from '@/types/ai';
import type { WorkflowProfile } from '@/types/workflow';
import AiModelSelector from '@/components/common/AiModelSelector.vue';
import AiProfileSelector from '@/components/common/AiProfileSelector.vue';
import AiReasoningSelector from '@/components/common/AiReasoningSelector.vue';
import HelpTooltip from '@/components/common/HelpTooltip.vue';
import SettingsSection from '@/components/layout/SettingsSection.vue';

const emit = defineEmits<{ saved: [] }>();
const aiStore = useAiStore();
const profile = computed(() => aiStore.activeProfile);
const isOpenRouter = computed(() => profile.value.provider === 'openrouter');

function save() {
  void aiStore.saveConfig();
  emit('saved');
}

function saveAndRefreshModels() {
  save();
  void aiStore.refreshModels(true, profile.value.id);
}

// Profile management
function removeActiveProfile() {
  aiStore.removeProfile(profile.value.id);
  emit('saved');
}

function changeProvider(value: unknown) {
  if (typeof value !== 'string' || value === profile.value.provider) return;
  const provider = value as AiProviderKind;
  profile.value.provider = provider;
  profile.value.selectedModel =
    provider === 'openrouter' ? DEFAULT_AI_PROFILE.selectedModel : '';
  if (provider === 'openai-compatible' && !profile.value.baseUrl.trim())
    profile.value.baseUrl = DEFAULT_COMPATIBLE_BASE_URL;
  saveAndRefreshModels();
}

// API key and connection test
const apiKeyDraft = ref('');
const isTesting = ref(false);
const testResult = ref<{ ok: boolean; message: string } | null>(null);
const hasApiKey = computed(() => !!profile.value.apiKey.trim());

watch(
  () => profile.value.id,
  () => {
    apiKeyDraft.value = '';
    testResult.value = null;
  }
);

function commitApiKey() {
  const key = apiKeyDraft.value.trim();
  if (!key) return;
  profile.value.apiKey = key;
  apiKeyDraft.value = '';
  saveAndRefreshModels();
}

function clearApiKey() {
  profile.value.apiKey = '';
  apiKeyDraft.value = '';
  save();
}

async function testConnection() {
  commitApiKey();
  isTesting.value = true;
  testResult.value = null;
  try {
    testResult.value = {
      ok: true,
      message: await testProfileConnection(profile.value)
    };
    void aiStore.refreshModels(true, profile.value.id);
  } catch (error) {
    testResult.value = {
      ok: false,
      message: error instanceof Error ? error.message : String(error)
    };
  } finally {
    isTesting.value = false;
  }
}

// Sampling sliders
type NumericProfileKey =
  | 'temperature'
  | 'contextTokenLimit'
  | 'maxOutputTokens';

function sliderModel(key: NumericProfileKey, maximum?: () => number) {
  return computed<number[]>({
    get: () => [
      maximum ? Math.min(profile.value[key], maximum()) : profile.value[key]
    ],
    set: ([value]) => {
      profile.value[key] = value ?? DEFAULT_AI_PROFILE[key];
    }
  });
}

const contextMaximum = computed(() =>
  Math.max(8192, aiStore.selectedModelInfo?.context_length ?? 131072)
);
const temperature = sliderModel('temperature');
const contextTokens = sliderModel(
  'contextTokenLimit',
  () => contextMaximum.value
);
const responseTokens = sliderModel('maxOutputTokens');
const topP = computed<number[]>({
  get: () => [profile.value.topP ?? 1],
  set: ([value]) => {
    profile.value.topP = value ?? 1;
  }
});

function toggleTopP(enabled: boolean) {
  profile.value.topP = enabled ? 1 : null;
  save();
}

const toolSteps = computed<number[]>({
  get: () => [aiStore.config.maxToolSteps],
  set: ([value]) => {
    aiStore.config.maxToolSteps = value ?? 8;
  }
});

// Task overrides
const TASKS: Array<{ task: AiTask; label: string; hint: string }> = [
  {
    task: 'title',
    label: 'Chat Titles',
    hint: 'Names a chat after its first message. A small, fast model works best.'
  },
  {
    task: 'enhancer',
    label: 'Prompt Enhancer',
    hint: 'Used by the Enhance prompt dialog in the generator.'
  },
  {
    task: 'character',
    label: 'Tags to Natural Language',
    hint: 'Used by the Character Helper to turn its tags into sentences.'
  }
];

function overrideProfile(task: AiTask): AiProfile {
  return aiStore.taskTarget(task).profile;
}

function setOverrideProfile(task: AiTask, profileId: string) {
  const override = aiStore.config.overrides[task];
  override.profileId = profileId;
  override.model = '';
  save();
}

function setOverrideModel(task: AiTask, model: string) {
  aiStore.config.overrides[task].model = model;
  save();
}

// Custom instructions
const instructionProfile = ref<WorkflowProfile>(useWorkflowStore().profile);
const instructionKeys = computed(
  () => PROFILE_INSTRUCTION_KEYS[instructionProfile.value]
);
</script>
<template>
  <SettingsSection title="Image Prompt Assistant">
    <template #icon>
      <Sparkles class="h-3.5 w-3.5" />
    </template>
    <template #actions>
      <Button
        v-if="isOpenRouter"
        type="button"
        variant="outline"
        size="sm"
        class="text-xs"
        @click="openUrl('https://openrouter.ai/settings/keys')"
      >
        <ExternalLink class="h-3.5 w-3.5" />
        Get OpenRouter Key
      </Button>
    </template>

    <!-- Profile -->
    <Field class="gap-1.5">
      <div class="flex items-center gap-1.5">
        <FieldLabel class="text-xs">Active Profile</FieldLabel>
        <HelpTooltip
          text="Each profile keeps its own provider, key, model and sampling settings. Switch profiles here or in the assistant drawer."
        />
      </div>
      <div class="flex items-center gap-1.5">
        <AiProfileSelector
          :model-value="profile.id"
          @update:model-value="
            (id) => {
              aiStore.setActiveProfile(id);
              emit('saved');
            }
          "
        />
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button
              variant="outline"
              size="icon"
              class="h-8 w-8 shrink-0"
              title="Add profile"
            >
              <Plus class="h-3.5 w-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              v-for="option in AI_PROVIDERS"
              :key="option.value"
              class="text-xs"
              @click="
                () => {
                  aiStore.addProfile(option.value);
                  emit('saved');
                }
              "
            >
              New {{ option.label }} profile
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="outline"
          size="icon"
          class="h-8 w-8 shrink-0"
          title="Duplicate profile"
          @click="
            () => {
              aiStore.duplicateProfile(profile.id);
              emit('saved');
            }
          "
        >
          <Copy class="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="outline"
          size="icon"
          class="hover:text-destructive h-8 w-8 shrink-0"
          title="Delete profile"
          :disabled="aiStore.config.profiles.length <= 1"
          @click="removeActiveProfile"
        >
          <Trash2 class="h-3.5 w-3.5" />
        </Button>
      </div>
    </Field>

    <div class="grid gap-4 sm:grid-cols-2">
      <Field class="gap-1.5">
        <FieldLabel class="text-xs">Profile Name</FieldLabel>
        <Input
          v-model="profile.name"
          class="h-8 text-xs"
          @change="
            () => {
              if (!profile.name.trim()) profile.name = 'Untitled';
              save();
            }
          "
        />
      </Field>
      <Field class="gap-1.5">
        <FieldLabel class="text-xs">Provider</FieldLabel>
        <ToggleGroup
          :model-value="profile.provider"
          type="single"
          variant="outline"
          aria-label="AI provider"
          class="border-border bg-muted/60 h-8 w-full rounded-md border p-0.5"
          @update:model-value="changeProvider"
        >
          <ToggleGroupItem
            v-for="option in AI_PROVIDERS"
            :key="option.value"
            :value="option.value"
            class="data-[state=on]:bg-background data-[state=on]:text-foreground h-7 flex-1 px-2.5 text-xs data-[state=on]:shadow-xs"
          >
            {{ option.label }}
          </ToggleGroupItem>
        </ToggleGroup>
      </Field>
    </div>

    <!-- Base URL -->
    <Field v-if="profile.provider === 'openai-compatible'" class="gap-1.5">
      <div class="flex items-center gap-1.5">
        <FieldLabel class="text-xs">Base URL</FieldLabel>
        <HelpTooltip
          text="Any OpenAI-style chat completions endpoint, such as LM Studio, Ollama, vLLM, llama.cpp or a hosted gateway. Include the version path, usually /v1."
        />
      </div>
      <Input
        v-model="profile.baseUrl"
        :placeholder="DEFAULT_COMPATIBLE_BASE_URL"
        class="h-8 font-mono text-xs"
        @change="saveAndRefreshModels"
      />
    </Field>

    <!-- API Key -->
    <Field class="gap-1.5">
      <div class="flex items-center justify-between">
        <FieldLabel class="text-xs">
          {{ isOpenRouter ? 'OpenRouter API Key' : 'API Key (Optional)' }}
        </FieldLabel>
        <button
          type="button"
          :disabled="
            isTesting ||
            (isOpenRouter ? !apiKeyDraft && !hasApiKey : !profile.baseUrl)
          "
          class="text-primary flex cursor-pointer items-center gap-1 text-xs hover:underline disabled:cursor-not-allowed disabled:opacity-50"
          @click="testConnection"
        >
          <Loader2 v-if="isTesting" class="h-3 w-3 animate-spin" />
          <Wifi v-else class="h-3 w-3" />
          <span>Test Connection</span>
        </button>
      </div>
      <div class="relative">
        <Input
          v-model="apiKeyDraft"
          type="password"
          autocomplete="new-password"
          :placeholder="hasApiKey ? 'Saved' : 'Enter API key'"
          class="pr-10 font-mono text-xs"
          @keydown.enter="commitApiKey"
          @blur="commitApiKey"
        />
        <button
          v-if="hasApiKey && !apiKeyDraft"
          type="button"
          class="text-muted-foreground hover:text-destructive absolute top-1/2 right-2.5 -translate-y-1/2 p-1 transition-colors"
          title="Remove saved API key"
          @click="clearApiKey"
        >
          <Trash2 class="h-3.5 w-3.5" />
        </button>
      </div>
      <div
        v-if="testResult"
        class="text-xs"
        :class="testResult.ok ? 'text-emerald-500' : 'text-destructive'"
      >
        {{ testResult.message }}
      </div>
    </Field>

    <!-- Model -->
    <Field class="gap-1.5">
      <FieldLabel class="text-xs">Default Model</FieldLabel>
      <AiModelSelector
        :profile-id="profile.id"
        :model-value="profile.selectedModel"
        :placeholder="isOpenRouter ? 'Select model' : 'Type or pick a model ID'"
        @change="
          (val) => {
            profile.selectedModel = val;
            save();
          }
        "
      />
    </Field>

    <AiReasoningSelector :profile-id="profile.id" />

    <div
      v-if="profile.provider === 'openai-compatible'"
      class="border-border/60 bg-muted/20 flex items-center justify-between gap-3 rounded-lg border p-3"
    >
      <div class="flex items-center gap-1.5">
        <Label
          for="ai-vision-support-switch"
          class="text-foreground cursor-pointer text-xs font-medium"
        >
          Vision Input
        </Label>
        <HelpTooltip
          text="Turn on for vision models so attachments and reference images are sent."
        />
      </div>
      <Switch
        id="ai-vision-support-switch"
        :model-value="profile.visionSupport"
        @update:model-value="
          (val: boolean) => {
            profile.visionSupport = val;
            save();
          }
        "
      />
    </div>

    <!-- Sampling -->
    <div class="border-border/60 bg-muted/20 grid gap-4 rounded-lg border p-3">
      <Field class="gap-2">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <FieldLabel class="text-xs">Temperature</FieldLabel>
            <HelpTooltip
              text="Higher values give more varied replies. Lower values are more predictable."
            />
          </div>
          <span class="text-primary font-mono text-xs">
            {{ profile.temperature.toFixed(1) }}
          </span>
        </div>
        <Slider
          v-model="temperature"
          :min="0"
          :max="2"
          :step="0.1"
          aria-label="AI temperature"
          @value-commit="save"
        />
      </Field>

      <Field class="gap-2">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <Label
              for="ai-top-p-switch"
              class="flex cursor-pointer items-center gap-2 text-xs"
            >
              <Switch
                id="ai-top-p-switch"
                :model-value="profile.topP !== null"
                @update:model-value="toggleTopP"
              />
              Top P
            </Label>
            <HelpTooltip
              text="Limits sampling to the most likely tokens. When off, the provider default applies."
            />
          </div>
          <span class="text-primary font-mono text-xs">
            {{ profile.topP === null ? 'Default' : profile.topP.toFixed(2) }}
          </span>
        </div>
        <Slider
          v-if="profile.topP !== null"
          v-model="topP"
          :min="0.05"
          :max="1"
          :step="0.05"
          aria-label="AI top P"
          @value-commit="save"
        />
      </Field>

      <Field class="gap-2">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <FieldLabel class="text-xs">Chat Context Tokens</FieldLabel>
            <HelpTooltip
              text="Approximate chat history budget sent with each message, capped by the model context size when it is known."
            />
          </div>
          <span class="text-primary font-mono text-xs">
            {{ contextTokens[0]?.toLocaleString() }}
          </span>
        </div>
        <Slider
          v-model="contextTokens"
          :min="2048"
          :max="contextMaximum"
          :step="1024"
          aria-label="Chat context token budget"
          @value-commit="save"
        />
      </Field>

      <Field class="gap-2">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <FieldLabel class="text-xs">Response Tokens</FieldLabel>
            <HelpTooltip
              text="Maximum length of one reply, thinking included."
            />
          </div>
          <span class="text-primary font-mono text-xs">
            {{ profile.maxOutputTokens.toLocaleString() }}
          </span>
        </div>
        <Slider
          v-model="responseTokens"
          :min="512"
          :max="32768"
          :step="512"
          aria-label="Maximum AI response tokens"
          @value-commit="save"
        />
      </Field>
    </div>

    <!-- OpenRouter routing -->
    <template v-if="isOpenRouter">
      <Field class="gap-1.5">
        <div class="flex items-center gap-1.5">
          <FieldLabel class="text-xs">Provider Routing Order</FieldLabel>
          <HelpTooltip
            text="Comma-separated OpenRouter provider slugs to try first."
          />
        </div>
        <Input
          v-model="profile.providerOverride"
          placeholder="deepinfra, together"
          class="h-8 font-mono text-xs"
          @change="save"
        />
      </Field>

      <div
        class="border-border/60 bg-muted/20 flex items-center justify-between rounded-lg border p-3"
      >
        <div class="flex items-center gap-1.5">
          <Label
            for="ai-provider-fallbacks-switch"
            class="text-foreground cursor-pointer text-xs font-medium"
          >
            Allow Provider Fallbacks
          </Label>
          <HelpTooltip
            text="Lets OpenRouter use other providers when the preferred ones are unavailable."
          />
        </div>
        <Switch
          id="ai-provider-fallbacks-switch"
          :model-value="profile.allowProviderFallbacks"
          @update:model-value="
            (val: boolean) => {
              profile.allowProviderFallbacks = val;
              save();
            }
          "
        />
      </div>
    </template>

    <!-- Custom headers -->
    <Field class="gap-1.5">
      <div class="flex items-center gap-1.5">
        <FieldLabel class="text-xs">Extra Headers</FieldLabel>
        <HelpTooltip
          text="Optional. One Name: value per line, sent with every request from this profile."
        />
      </div>
      <Textarea
        v-model="profile.customHeaders"
        rows="2"
        placeholder="X-Custom-Header: value"
        class="min-h-16 resize-y font-mono text-xs"
        @change="saveAndRefreshModels"
      />
    </Field>

    <!-- Task overrides -->
    <div class="flex items-center gap-1.5">
      <span class="text-foreground text-xs font-medium">Task Overrides</span>
      <HelpTooltip
        text="Route a task to another profile or model. Empty fields follow the active profile."
      />
    </div>
    <div class="border-border/60 bg-muted/20 grid gap-4 rounded-lg border p-3">
      <Field v-for="item in TASKS" :key="item.task" class="gap-1.5">
        <div class="flex items-center gap-1.5">
          <FieldLabel class="text-xs">{{ item.label }}</FieldLabel>
          <HelpTooltip :text="item.hint" />
        </div>
        <div class="grid gap-1.5 sm:grid-cols-2">
          <AiProfileSelector
            :model-value="aiStore.config.overrides[item.task].profileId"
            inherit-label="Active profile"
            @update:model-value="(id) => setOverrideProfile(item.task, id)"
          />
          <div class="flex items-center gap-1.5">
            <AiModelSelector
              :profile-id="overrideProfile(item.task).id"
              :model-value="aiStore.config.overrides[item.task].model"
              :placeholder="`Profile default (${overrideProfile(item.task).selectedModel || 'none'})`"
              @change="(val) => setOverrideModel(item.task, val)"
            />
            <Button
              v-if="aiStore.config.overrides[item.task].model"
              variant="ghost"
              size="icon"
              class="h-8 w-8 shrink-0"
              title="Use the profile default model"
              @click="setOverrideModel(item.task, '')"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </Field>
    </div>

    <!-- Agent behaviour -->
    <div class="border-border/60 bg-muted/20 grid gap-4 rounded-lg border p-3">
      <Field class="gap-2">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5">
            <FieldLabel class="text-xs">Max Agent Steps</FieldLabel>
            <HelpTooltip
              text="How many tool calls and follow-ups the assistant may chain in one reply."
            />
          </div>
          <span class="text-primary font-mono text-xs">
            {{ aiStore.config.maxToolSteps }}
          </span>
        </div>
        <Slider
          v-model="toolSteps"
          :min="1"
          :max="24"
          :step="1"
          aria-label="Maximum assistant tool steps per reply"
          @value-commit="save"
        />
      </Field>

      <div class="flex items-center justify-between">
        <div class="flex items-center gap-1.5">
          <Label
            for="ai-auto-apply-switch"
            class="text-foreground cursor-pointer text-xs font-medium"
          >
            Auto-Apply Studio Actions
          </Label>
          <HelpTooltip
            text="Applies prompt changes and queues generations the assistant requests without asking for approval."
          />
        </div>
        <Switch
          id="ai-auto-apply-switch"
          :model-value="aiStore.config.autoApply"
          @update:model-value="
            (val: boolean) => {
              aiStore.config.autoApply = val;
              save();
            }
          "
        />
      </div>
    </div>

    <!-- Custom Instructions Profile -->
    <div class="flex items-center justify-between gap-3">
      <div class="flex items-center gap-1.5">
        <span class="text-foreground text-xs font-medium">
          Custom Instructions
        </span>
        <HelpTooltip
          text="Anima and MOSS keep separate instructions. Image-prompting scope and output formats always apply."
        />
      </div>
      <ToggleGroup
        :model-value="instructionProfile"
        type="single"
        variant="outline"
        aria-label="Custom instructions profile"
        class="border-border bg-muted/60 h-8 shrink-0 rounded-md border p-0.5"
        @update:model-value="
          (value) => {
            if (value) instructionProfile = value as WorkflowProfile;
          }
        "
      >
        <ToggleGroupItem
          v-for="option in WORKFLOW_PROFILES"
          :key="option.value"
          :value="option.value"
          class="data-[state=on]:bg-background data-[state=on]:text-foreground h-7 px-2.5 text-xs data-[state=on]:shadow-xs"
        >
          {{ option.label }}
        </ToggleGroupItem>
      </ToggleGroup>
    </div>

    <!-- Chatbot Assistant Custom Instructions -->
    <Field class="gap-1.5">
      <FieldLabel class="text-xs"> Assistant Preferences </FieldLabel>
      <Textarea
        :model-value="aiStore.config[instructionKeys.assistant]"
        rows="3"
        placeholder="Optional, e.g. prefer concise hybrid prompts and restrained lighting."
        class="max-h-96 min-h-32 resize-y font-mono text-xs leading-relaxed"
        @update:model-value="
          (val) => {
            aiStore.config[instructionKeys.assistant] = String(val);
            void aiStore.saveConfig();
          }
        "
      />
    </Field>

    <!-- Prompt Enhancer Custom Instructions -->
    <Field class="gap-1.5">
      <div class="flex items-center justify-between gap-3">
        <FieldLabel class="text-xs"> Enhancer Instructions </FieldLabel>
        <Label
          for="enhancer-use-assistant-instruction"
          class="flex cursor-pointer items-center gap-2 text-xs"
        >
          Use assistant instruction
          <Switch
            id="enhancer-use-assistant-instruction"
            :model-value="aiStore.config.enhancerUsesAssistantInstruction"
            @update:model-value="
              (val: boolean) => {
                aiStore.config.enhancerUsesAssistantInstruction = val;
                save();
              }
            "
          />
        </Label>
      </div>
      <Textarea
        :model-value="aiStore.config[instructionKeys.enhancer]"
        :disabled="aiStore.config.enhancerUsesAssistantInstruction"
        rows="3"
        :placeholder="
          aiStore.config.enhancerUsesAssistantInstruction
            ? 'Using assistant instructions'
            : 'Optional custom guidelines'
        "
        class="max-h-96 min-h-24 resize-y font-mono text-xs leading-relaxed"
        @update:model-value="
          (val) => {
            aiStore.config[instructionKeys.enhancer] = String(val);
            void aiStore.saveConfig();
          }
        "
      />
    </Field>
  </SettingsSection>
</template>
