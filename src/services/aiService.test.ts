import { describe, expect, it, vi } from 'vitest';
import { TAGS_TO_NATURAL_SYSTEM_PROMPT } from '../data/aiPrompts';
import type { AiConfig, AiProfile, OpenRouterModel } from '../types/ai';
import {
  convertTagsToNatural,
  DEFAULT_AI_CONFIG,
  DEFAULT_AI_PROFILE,
  getLanguageModel,
  normalizeAiConfig,
  parseCustomHeaders,
  profileInstructions,
  resolveTask,
  supportsReasoning
} from './aiService';

const generateText = vi.hoisted(() => vi.fn());

vi.mock('ai', () => ({ generateText }));

const providers = vi.hoisted(() => ({
  openRouter: vi.fn((modelId: string, settings: Record<string, unknown>) => ({
    modelId,
    settings
  })),
  compatibleSettings: vi.fn<(settings: Record<string, unknown>) => void>(),
  isTauri: vi.fn(() => false),
  tauriFetch: vi.fn(async (_input: unknown, _init?: RequestInit) =>
    Response.json({})
  )
}));

vi.mock(import('@tauri-apps/api/core'), async (importOriginal) => ({
  ...(await importOriginal()),
  isTauri: providers.isTauri
}));

vi.mock(import('@tauri-apps/plugin-http'), async (importOriginal) => ({
  ...(await importOriginal()),
  fetch: providers.tauriFetch
}));

vi.mock('@openrouter/ai-sdk-provider', () => ({
  createOpenRouter: () => providers.openRouter
}));

vi.mock('@ai-sdk/openai-compatible', () => ({
  createOpenAICompatible: (settings: Record<string, unknown>) => {
    providers.compatibleSettings(settings);
    return (modelId: string) => ({ modelId });
  }
}));

const reasoningModel: OpenRouterModel = {
  id: DEFAULT_AI_PROFILE.selectedModel,
  name: 'Test',
  supported_parameters: ['reasoning']
};

function profileWith(overrides: Partial<AiProfile> = {}): AiProfile {
  return { ...DEFAULT_AI_PROFILE, ...overrides };
}

function reasoningSent(
  reasoningEffort: string | undefined,
  model?: OpenRouterModel,
  modelId?: string
) {
  const profile = profileWith({
    reasoningEffort: reasoningEffort as AiProfile['reasoningEffort']
  });
  getLanguageModel(profile, modelId, model);
  return providers.openRouter.mock.lastCall?.[1].reasoning;
}

describe('supportsReasoning', () => {
  it('reads the model capabilities', () => {
    expect(supportsReasoning(reasoningModel)).toBe(true);
    expect(supportsReasoning()).toBe(false);
  });
});

describe('profileInstructions', () => {
  const config: AiConfig = {
    ...DEFAULT_AI_CONFIG,
    customSystemPrompt: 'anima chat',
    enhancerSystemPrompt: 'anima enhance',
    mossCustomSystemPrompt: 'moss chat',
    mossEnhancerSystemPrompt: 'moss enhance'
  };

  it('keeps each profile on its own instructions', () => {
    expect(profileInstructions(config, 'anima')).toEqual({
      assistant: 'anima chat',
      enhancer: 'anima enhance'
    });
    expect(profileInstructions(config, 'moss')).toEqual({
      assistant: 'moss chat',
      enhancer: 'moss enhance'
    });
  });

  it("reuses the profile's assistant instruction for the enhancer when asked", () => {
    const shared = { ...config, enhancerUsesAssistantInstruction: true };

    expect(profileInstructions(shared, 'moss').enhancer).toBe('moss chat');
  });
});

describe('normalizeAiConfig', () => {
  it('moves a legacy flat config into one OpenRouter profile', () => {
    const config = normalizeAiConfig({
      apiKey: 'legacy-key',
      selectedModel: 'openai/gpt-4o',
      titleModel: 'openai/gpt-4o-mini',
      temperature: 1.2,
      autoApply: true
    });

    expect(config.profiles).toEqual([
      {
        ...DEFAULT_AI_PROFILE,
        apiKey: 'legacy-key',
        selectedModel: 'openai/gpt-4o',
        temperature: 1.2
      }
    ]);
    expect(config.overrides.title).toEqual({
      profileId: '',
      model: 'openai/gpt-4o-mini'
    });
    expect(config.autoApply).toBe(true);
    expect(config).not.toHaveProperty('apiKey');
  });

  it('keeps AI Normalization off for configs saved without it', () => {
    expect(DEFAULT_AI_CONFIG.aiNormalization).toBe(false);
    expect(normalizeAiConfig({ autoApply: true }).aiNormalization).toBe(false);
  });

  it('restores a saved AI Normalization choice', () => {
    expect(normalizeAiConfig({ aiNormalization: true }).aiNormalization).toBe(
      true
    );
  });

  it('falls back to the first profile when the active one is missing', () => {
    const config = normalizeAiConfig({
      profiles: [{ ...DEFAULT_AI_PROFILE, id: 'local' }],
      activeProfileId: 'deleted'
    });

    expect(config.activeProfileId).toBe('local');
  });
});

describe('resolveTask', () => {
  const local = profileWith({
    id: 'local',
    provider: 'openai-compatible',
    selectedModel: 'qwen3'
  });
  const config: AiConfig = {
    ...DEFAULT_AI_CONFIG,
    profiles: [DEFAULT_AI_PROFILE, local],
    overrides: {
      title: { profileId: 'local', model: '' },
      enhancer: { profileId: '', model: 'openai/gpt-4o' },
      character: { profileId: '', model: '' }
    }
  };

  it("uses the override profile's default model", () => {
    expect(resolveTask(config, 'title')).toEqual({
      profile: local,
      modelId: 'qwen3'
    });
  });

  it('uses the override model on the active profile', () => {
    expect(resolveTask(config, 'enhancer')).toEqual({
      profile: DEFAULT_AI_PROFILE,
      modelId: 'openai/gpt-4o'
    });
  });
});

describe('convertTagsToNatural', () => {
  const TAGS_JSON = '{"hair":["aqua hair"]}';
  const target = {
    profile: profileWith({ apiKey: 'key' }),
    modelId: 'openai/gpt-4o'
  };
  const convert = () =>
    convertTagsToNatural(target, TAGS_JSON, new AbortController().signal);

  it('sends only its own prompt and the tags to the task model', async () => {
    generateText.mockResolvedValue({
      text: 'Aqua hair.',
      finishReason: 'stop'
    });

    await convert();

    expect(generateText.mock.lastCall?.[0]).toMatchObject({
      model: { modelId: 'openai/gpt-4o' },
      system: TAGS_TO_NATURAL_SYSTEM_PROMPT,
      prompt: TAGS_JSON
    });
  });

  it.each([
    ['thinking', '<think>Plan "it".</think>\n\nShe has aqua hair.'],
    ['a code fence', '```text\nShe has aqua hair.\n```'],
    ['wrapping quotes', '"She has aqua hair."']
  ])('strips %s from the reply', async (_, text) => {
    generateText.mockResolvedValue({ text, finishReason: 'stop' });

    await expect(convert()).resolves.toBe('She has aqua hair.');
  });

  it('rejects a cut off reply', async () => {
    generateText.mockResolvedValue({ text: 'She has', finishReason: 'length' });

    await expect(convert()).rejects.toThrow(/cut off/u);
  });

  it('rejects an empty reply', async () => {
    generateText.mockResolvedValue({
      text: '<think>Hm.</think>',
      finishReason: 'stop'
    });

    await expect(convert()).rejects.toThrow(/empty reply/u);
  });

  it('asks for the missing API key before sending anything', async () => {
    await expect(
      convertTagsToNatural(
        { profile: profileWith(), modelId: 'x' },
        TAGS_JSON,
        new AbortController().signal
      )
    ).rejects.toThrow(/API key/u);
    expect(generateText).not.toHaveBeenCalled();
  });
});

describe('parseCustomHeaders', () => {
  it('reads one header per line and skips malformed lines', () => {
    expect(
      parseCustomHeaders('X-Org: team-a\n\nbroken\nX-Url: http://a:1')
    ).toEqual({ 'X-Org': 'team-a', 'X-Url': 'http://a:1' });
  });
});

describe('getLanguageModel for OpenRouter', () => {
  const efforts = [
    'none',
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh'
  ] as const;

  it.each(efforts)(
    'sends %s effort to a selected reasoning model',
    (effort) => {
      expect(reasoningSent(effort, reasoningModel)).toEqual({ effort });
    }
  );

  it.each(efforts)(
    'omits %s effort when the model cannot be checked',
    (effort) => {
      expect(reasoningSent(effort)).toBeUndefined();
      expect(
        reasoningSent(effort, { ...reasoningModel, supported_parameters: [] })
      ).toBeUndefined();
      expect(reasoningSent(effort, reasoningModel, 'other')).toBeUndefined();
    }
  );

  it.each(['default', undefined, 'invalid'])(
    'omits the %s effort',
    (effort) => {
      expect(reasoningSent(effort, reasoningModel)).toBeUndefined();
    }
  );

  it('sends the provider routing order', () => {
    getLanguageModel(
      profileWith({ providerOverride: 'DeepInfra, together' }),
      undefined,
      reasoningModel
    );

    expect(providers.openRouter.mock.lastCall?.[1].provider).toEqual({
      order: ['deepinfra', 'together'],
      allow_fallbacks: true
    });
  });
});

function lastSettings() {
  return providers.compatibleSettings.mock.lastCall?.[0] ?? {};
}

describe('getLanguageModel for OpenAI compatible endpoints', () => {
  const compatible = profileWith({
    provider: 'openai-compatible',
    baseUrl: 'http://localhost:1234/v1/',
    apiKey: '',
    selectedModel: 'qwen3',
    customHeaders: 'X-Org: team-a'
  });

  it('connects to the trimmed base URL with the custom headers', () => {
    getLanguageModel(compatible);

    expect(lastSettings()).toMatchObject({
      baseURL: 'http://localhost:1234/v1',
      apiKey: undefined,
      headers: { 'X-Org': 'team-a' }
    });
  });

  it('adds reasoning_effort to the request body when an effort is set', () => {
    getLanguageModel({ ...compatible, reasoningEffort: 'high' });
    const transform = lastSettings().transformRequestBody as (
      body: Record<string, unknown>
    ) => Record<string, unknown>;

    expect(transform({ model: 'qwen3' })).toEqual({
      model: 'qwen3',
      reasoning_effort: 'high'
    });
  });

  it('sends requests natively without an Origin header inside Tauri', async () => {
    providers.isTauri.mockReturnValue(true);
    getLanguageModel(compatible);
    const send = lastSettings().fetch as typeof fetch;

    await send('http://localhost:1234/v1/models', {
      headers: { Authorization: 'Bearer key' }
    });
    const headers = new Headers(
      providers.tauriFetch.mock.lastCall?.[1]?.headers
    );

    expect(headers.get('Origin')).toBe('');
    expect(headers.get('Authorization')).toBe('Bearer key');
  });

  it('leaves the request body alone when reasoning is turned off', () => {
    getLanguageModel(
      { ...compatible, reasoningEffort: 'high' },
      'qwen3',
      undefined,
      false
    );

    expect(lastSettings().transformRequestBody).toBeUndefined();
  });
});
