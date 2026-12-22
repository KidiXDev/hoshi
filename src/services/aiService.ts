import { BRAND_NAME, REPO_URL } from '@/lib/brand';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { isTauri } from '@tauri-apps/api/core';
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { generateText } from 'ai';
import {
  CHAT_TITLE_SYSTEM_PROMPT,
  TAGS_TO_NATURAL_SYSTEM_PROMPT
} from '../data/aiPrompts';
import type {
  AiConfig,
  AiProfile,
  AiProviderKind,
  AiReasoningEffort,
  AiTask,
  OpenRouterModel
} from '../types/ai';
import type { WorkflowProfile } from '../types/workflow';

export const AI_PROVIDERS: Array<{ value: AiProviderKind; label: string }> = [
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'openai-compatible', label: 'OpenAI Compatible' }
];

export const DEFAULT_COMPATIBLE_BASE_URL = 'http://localhost:1234/v1';

export const REASONING_EFFORTS: AiReasoningEffort[] = [
  'default',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh'
];

export const DEFAULT_AI_PROFILE: AiProfile = {
  id: 'default',
  name: 'OpenRouter',
  provider: 'openrouter',
  apiKey: '',
  baseUrl: '',
  selectedModel: 'deepseek/deepseek-v4-flash-vision-exp',
  temperature: 0.7,
  topP: null,
  contextTokenLimit: 32768,
  maxOutputTokens: 4096,
  reasoningEffort: 'default',
  providerOverride: '',
  allowProviderFallbacks: true,
  visionSupport: false,
  customHeaders: ''
};

export const DEFAULT_AI_CONFIG: AiConfig = {
  profiles: [DEFAULT_AI_PROFILE],
  activeProfileId: DEFAULT_AI_PROFILE.id,
  overrides: {
    title: { profileId: '', model: '' },
    enhancer: { profileId: '', model: '' },
    character: { profileId: '', model: '' }
  },
  maxToolSteps: 8,
  customSystemPrompt: '',
  enhancerSystemPrompt: '',
  mossCustomSystemPrompt: '',
  mossEnhancerSystemPrompt: '',
  enhancerUsesAssistantInstruction: false,
  autoApply: false,
  aiNormalization: false
};

type InstructionKey = Extract<
  keyof AiConfig,
  | 'customSystemPrompt'
  | 'enhancerSystemPrompt'
  | 'mossCustomSystemPrompt'
  | 'mossEnhancerSystemPrompt'
>;

export const PROFILE_INSTRUCTION_KEYS: Record<
  WorkflowProfile,
  { assistant: InstructionKey; enhancer: InstructionKey }
> = {
  anima: { assistant: 'customSystemPrompt', enhancer: 'enhancerSystemPrompt' },
  moss: {
    assistant: 'mossCustomSystemPrompt',
    enhancer: 'mossEnhancerSystemPrompt'
  }
};

export const cutOffMessage = (maxOutputTokens: number) =>
  `Reply cut off: the model used all ${maxOutputTokens.toLocaleString()} response tokens, thinking included. Raise Response Tokens in AI settings or lower the reasoning effort.`;

export function profileInstructions(
  config: AiConfig,
  profile: WorkflowProfile
) {
  const keys = PROFILE_INSTRUCTION_KEYS[profile];
  const assistant = config[keys.assistant] ?? '';
  return {
    assistant,
    enhancer: config.enhancerUsesAssistantInstruction
      ? assistant
      : (config[keys.enhancer] ?? '')
  };
}

// Profiles and migration
function pickKnown<T extends object>(defaults: T, source: object): Partial<T> {
  return Object.fromEntries(
    Object.entries(source).filter(
      ([key, value]) => key in defaults && value !== undefined
    )
  ) as Partial<T>;
}

export function createAiProfile(
  provider: AiProviderKind,
  base: Partial<AiProfile> = {}
): AiProfile {
  const isOpenRouter = provider === 'openrouter';
  return {
    ...DEFAULT_AI_PROFILE,
    selectedModel: isOpenRouter ? DEFAULT_AI_PROFILE.selectedModel : '',
    baseUrl: isOpenRouter ? '' : DEFAULT_COMPATIBLE_BASE_URL,
    ...base,
    id: crypto.randomUUID(),
    name: base.name ?? (isOpenRouter ? 'OpenRouter' : 'OpenAI Compatible'),
    provider
  };
}

export function normalizeAiConfig(saved?: object | null): AiConfig {
  const source = (saved ?? {}) as Partial<AiConfig> & { titleModel?: string };
  const profiles =
    Array.isArray(source.profiles) && source.profiles.length > 0
      ? source.profiles.map((profile) => ({
          ...DEFAULT_AI_PROFILE,
          ...pickKnown(DEFAULT_AI_PROFILE, profile)
        }))
      : [{ ...DEFAULT_AI_PROFILE, ...pickKnown(DEFAULT_AI_PROFILE, source) }];
  return {
    ...DEFAULT_AI_CONFIG,
    ...pickKnown(DEFAULT_AI_CONFIG, source),
    profiles,
    activeProfileId: profiles.some((p) => p.id === source.activeProfileId)
      ? (source.activeProfileId as string)
      : profiles[0].id,
    overrides: {
      title: {
        profileId: '',
        model: source.titleModel ?? '',
        ...source.overrides?.title
      },
      enhancer: { profileId: '', model: '', ...source.overrides?.enhancer },
      character: { profileId: '', model: '', ...source.overrides?.character }
    }
  };
}

export function findProfile(config: AiConfig, id?: string): AiProfile {
  return (
    config.profiles.find((profile) => profile.id === id) ??
    config.profiles.find((profile) => profile.id === config.activeProfileId) ??
    config.profiles[0]
  );
}

export function resolveTask(config: AiConfig, task: AiTask) {
  const override = config.overrides[task];
  const profile = findProfile(config, override.profileId);
  return { profile, modelId: override.model.trim() || profile.selectedModel };
}

export function isProfileConfigured(profile: AiProfile): boolean {
  return profile.provider === 'openrouter'
    ? !!profile.apiKey.trim()
    : !!profile.baseUrl.trim();
}

export function missingConfigMessage(profile: AiProfile): string {
  return profile.provider === 'openrouter'
    ? `Add an OpenRouter API key to the "${profile.name}" AI profile in Settings.`
    : `Add a base URL to the "${profile.name}" AI profile in Settings.`;
}

export function parseCustomHeaders(text: string): Record<string, string> {
  return Object.fromEntries(
    text
      .split('\n')
      .map((line) => line.split(/:(.*)/su).map((part) => part.trim()))
      .filter(([name, value]) => name && value)
  );
}

function profileBaseUrl(profile: AiProfile): string {
  return profile.baseUrl.trim().replace(/\/+$/u, '');
}

const nativeFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set('Origin', '');
  return tauriFetch(input, { ...init, headers });
};

function providerFetch(profile: AiProfile): typeof fetch | undefined {
  return profile.provider === 'openai-compatible' && isTauri()
    ? nativeFetch
    : undefined;
}

async function getJson<T>(profile: AiProfile, url: string): Promise<T> {
  const response = await (providerFetch(profile) ?? fetch)(url, {
    headers: requestHeaders(profile)
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(
      `${response.status} ${response.statusText} ${body}`.trim().slice(0, 300)
    );
  }
  return JSON.parse(body) as T;
}

function requestHeaders(profile: AiProfile): Record<string, string> {
  const key = profile.apiKey.trim();
  return {
    ...parseCustomHeaders(profile.customHeaders),
    ...(key ? { Authorization: `Bearer ${key}` } : {})
  };
}

export function samplingOptions(profile: AiProfile) {
  return {
    temperature: profile.temperature,
    topP: profile.topP ?? undefined,
    maxOutputTokens: profile.maxOutputTokens
  };
}

export const POPULAR_MODELS: OpenRouterModel[] = [
  {
    id: 'deepseek/deepseek-v4-flash-vision-exp',
    name: 'DeepSeek V4 Flash Vision (Exp)',
    description:
      'High performance multimodal model with vision and prompt engineering capabilities.',
    context_length: 131072,
    architecture: {
      modality: 'text+image->text',
      input_modalities: ['text', 'image'],
      output_modalities: ['text']
    }
  },
  {
    id: 'google/gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    description: 'Ultra-fast multimodal model with strong reasoning & vision.',
    context_length: 1048576,
    pricing: { prompt: '0.00000015', completion: '0.0000006' },
    architecture: {
      modality: 'text+image->text',
      input_modalities: ['text', 'image'],
      output_modalities: ['text']
    }
  },
  {
    id: 'anthropic/claude-3.5-sonnet',
    name: 'Claude 3.5 Sonnet',
    description: 'Industry-leading prompt intelligence, nuance, and vision.',
    context_length: 200000,
    pricing: { prompt: '0.000003', completion: '0.000015' },
    architecture: {
      modality: 'text+image->text',
      input_modalities: ['text', 'image'],
      output_modalities: ['text']
    }
  },
  {
    id: 'openai/gpt-4o',
    name: 'GPT-4o',
    description: 'High-capability flagship model with vision and tool use.',
    context_length: 128000,
    pricing: { prompt: '0.0000025', completion: '0.00001' },
    architecture: {
      modality: 'text+image->text',
      input_modalities: ['text', 'image'],
      output_modalities: ['text']
    }
  },
  {
    id: 'openai/gpt-4o-mini',
    name: 'GPT-4o Mini',
    description: 'Affordable, fast multimodal model for everyday assistance.',
    context_length: 128000,
    pricing: { prompt: '0.00000015', completion: '0.0000006' },
    architecture: {
      modality: 'text+image->text',
      input_modalities: ['text', 'image'],
      output_modalities: ['text']
    }
  },
  {
    id: 'deepseek/deepseek-chat',
    name: 'DeepSeek V3',
    description: 'Strong open-weights model with excellent prompt generation.',
    context_length: 64000,
    pricing: { prompt: '0.00000014', completion: '0.00000028' },
    architecture: {
      modality: 'text->text',
      input_modalities: ['text'],
      output_modalities: ['text']
    }
  },
  {
    id: 'meta-llama/llama-3.3-70b-instruct',
    name: 'Llama 3.3 70B Instruct',
    description: 'High performance open instruct model.',
    context_length: 131072,
    pricing: { prompt: '0.00000012', completion: '0.0000003' },
    architecture: {
      modality: 'text->text',
      input_modalities: ['text'],
      output_modalities: ['text']
    }
  }
];

function normalizeModel(
  model: OpenRouterModel & { max_model_len?: number },
  provider: AiProviderKind
): OpenRouterModel {
  const name = model.name || model.id;
  return {
    ...model,
    name: provider === 'openrouter' ? name.replace(/^[^:]+:\s*/u, '') : name,
    context_length: model.context_length ?? model.max_model_len
  };
}

const modelCache = new Map<
  string,
  { models: OpenRouterModel[]; fetchedAt: number }
>();
const CACHE_TTL_MS = 1000 * 60 * 30;

function modelsEndpoint(profile: AiProfile): string {
  return profile.provider === 'openrouter'
    ? 'https://openrouter.ai/api/v1/models'
    : `${profileBaseUrl(profile)}/models`;
}

async function requestModels(profile: AiProfile): Promise<OpenRouterModel[]> {
  const json = await getJson<{ data?: OpenRouterModel[] }>(
    profile,
    modelsEndpoint(profile)
  );
  return Array.isArray(json.data)
    ? json.data.map((model) => normalizeModel(model, profile.provider))
    : [];
}

export async function fetchAvailableModels(
  profile: AiProfile,
  forceRefresh = false
): Promise<OpenRouterModel[]> {
  const fallback = profile.provider === 'openrouter' ? POPULAR_MODELS : [];
  if (profile.provider !== 'openrouter' && !isProfileConfigured(profile))
    return fallback;
  const cacheKey = `${modelsEndpoint(profile)}|${profile.apiKey.trim()}`;
  const cached = modelCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.models;
  }

  try {
    const models = await requestModels(profile);
    if (models.length > 0) {
      modelCache.set(cacheKey, { models, fetchedAt: Date.now() });
      return models;
    }
  } catch (error) {
    console.warn(`Error fetching models for ${profile.name}:`, error);
  }

  return cached?.models ?? fallback;
}

export async function testProfileConnection(profile: AiProfile) {
  if (profile.provider === 'openai-compatible') {
    const models = await requestModels(profile);
    return `Connected, ${models.length.toLocaleString()} models available`;
  }
  const json = await getJson<{ data?: { label?: string } }>(
    profile,
    'https://openrouter.ai/api/v1/auth/key'
  );
  return `Connected (${json.data?.label || 'key is valid'})`;
}

export function supportsReasoning(model?: OpenRouterModel): boolean {
  return model?.supported_parameters?.includes('reasoning') ?? false;
}

export function getLanguageModel(
  profile: AiProfile,
  modelId = profile.selectedModel,
  modelInfo?: OpenRouterModel,
  useReasoning = true
) {
  const effort =
    useReasoning &&
    profile.reasoningEffort !== 'default' &&
    REASONING_EFFORTS.includes(profile.reasoningEffort)
      ? profile.reasoningEffort
      : undefined;
  const headers = parseCustomHeaders(profile.customHeaders);

  if (profile.provider === 'openai-compatible') {
    return createOpenAICompatible({
      name: 'custom',
      baseURL: profileBaseUrl(profile),
      apiKey: profile.apiKey.trim() || undefined,
      headers,
      fetch: providerFetch(profile),
      includeUsage: true,
      transformRequestBody: effort
        ? (body) => ({ ...body, reasoning_effort: effort })
        : undefined
    })(modelId);
  }

  const settings: Record<string, unknown> = {};
  if (effort && modelInfo?.id === modelId && supportsReasoning(modelInfo)) {
    settings.reasoning = { effort };
  }

  const order = profile.providerOverride
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (order.length > 0) {
    settings.provider = {
      order,
      allow_fallbacks: profile.allowProviderFallbacks
    };
  }

  return createOpenRouter({
    apiKey: profile.apiKey.trim(),
    headers: { 'HTTP-Referer': REPO_URL, 'X-Title': BRAND_NAME, ...headers }
  })(modelId, settings);
}

const withoutThinking = (text: string) =>
  text.replaceAll(/<think>[\s\S]*?<\/think>/gu, '').trim();

export async function convertTagsToNatural(
  target: { profile: AiProfile; modelId: string; modelInfo?: OpenRouterModel },
  tagsJson: string,
  abortSignal: AbortSignal
): Promise<string> {
  const { profile, modelId, modelInfo } = target;
  if (!isProfileConfigured(profile))
    throw new Error(missingConfigMessage(profile));
  const { text, finishReason } = await generateText({
    model: getLanguageModel(profile, modelId, modelInfo),
    system: TAGS_TO_NATURAL_SYSTEM_PROMPT,
    prompt: tagsJson,
    ...samplingOptions(profile),
    abortSignal
  });
  if (finishReason === 'length')
    throw new Error(cutOffMessage(profile.maxOutputTokens));
  const converted = withoutThinking(text)
    .replace(/^```\w*\n([\s\S]*?)\n?```$/u, '$1')
    .replace(/^"([^"]*)"$/u, '$1')
    .trim();
  if (!converted) throw new Error('The model returned an empty reply.');
  return converted;
}

export async function generateChatTitle(
  config: AiConfig,
  firstMessage: string
): Promise<string> {
  const { profile, modelId } = resolveTask(config, 'title');
  const { text } = await generateText({
    model: getLanguageModel(profile, modelId, undefined, false),
    system: CHAT_TITLE_SYSTEM_PROMPT,
    prompt: firstMessage.slice(0, 2000),
    maxOutputTokens: 256,
    temperature: 0.3,
    providerOptions: {
      openrouter: { reasoning: { enabled: false } }
    }
  });
  return (
    withoutThinking(text)
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean)
      ?.replaceAll(/^["'`#*\s]+|["'`.!?*\s]+$/gu, '')
      .slice(0, 60) ?? ''
  );
}
