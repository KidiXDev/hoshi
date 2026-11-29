import { isStepCount, streamText, tool } from 'ai';
import { defineStore } from 'pinia';
import { computed, reactive, ref } from 'vue';
import { z } from 'zod';
import {
  buildAssistantSystemPrompt,
  buildPromptStudioContext
} from '../data/aiPrompts';
import {
  createAiProfile,
  cutOffMessage,
  DEFAULT_AI_CONFIG,
  fetchAvailableModels,
  findProfile,
  generateChatTitle,
  getLanguageModel,
  isProfileConfigured,
  missingConfigMessage,
  normalizeAiConfig,
  POPULAR_MODELS,
  profileInstructions,
  resolveTask,
  samplingOptions,
  supportsReasoning
} from '../services/aiService';
import {
  searchArtists,
  searchCharacters,
  searchCopyrights
} from '../services/animadexApi';
import { loadAppData, saveAppData } from '../services/appStorage';
import { characterDataTools } from '../services/characterDataTools';
import { LibraryService } from '../services/libraryService';
import { mossCatalogTools } from '../services/mossCatalogTools';
import type {
  AiConfig,
  AiProfile,
  AiProviderKind,
  AiTask,
  ChatMessage,
  ChatMessageAttachment,
  ChatMessageMention,
  ChatMessagePart,
  ChatSession,
  OpenRouterModel,
  ToolInvocation,
  ToolName
} from '../types/ai';
import type { CharacterData } from '../types/library';
import {
  limitChatContext,
  sanitizeLegacySessionInvocations,
  toModelMessages
} from '../utils/aiHistory';
import { supportsVision } from '../utils/aiMentions';
import { downscaledDataUrl } from '../utils/imageFiles';
import { searchCharacterEntries } from '../utils/librarySearch';
import { mossLayoutToDraft } from '../utils/mossLayout';
import { useComfyStore } from './comfyStore';
import { useWorkflowStore } from './workflowStore';

type ApprovalDecision = {
  action: 'accept' | 'decline';
  note?: string;
};

const READ_ONLY_TOOLS: ToolName[] = [
  'inspect_current_prompt',
  'search_animadex',
  'retrieve_animadex_tag_by_id',
  'search_character_library',
  'search_character_data',
  'roll_character_look',
  'search_moss_catalog'
];
const NOOP = () => {};

function normalizePromptLineBreaks(prompt: string): string {
  if (!prompt.includes('\\n')) return prompt;
  try {
    JSON.parse(prompt);
    return prompt;
  } catch {
    return prompt.replaceAll(/\\r\\n|\\n/gu, '\n');
  }
}

function appendTextPart(parts: ChatMessagePart[], text: string) {
  const lastPart = parts.at(-1);
  if (lastPart && lastPart.type === 'text') {
    lastPart.text += text;
  } else {
    parts.push({ type: 'text', text });
  }
}

function appendReasoningPart(parts: ChatMessagePart[], text: string) {
  const lastPart = parts.at(-1);
  if (lastPart?.type === 'reasoning' && !lastPart.isComplete) {
    lastPart.text += text;
  } else {
    parts.push({ type: 'reasoning', text });
  }
}

async function prepareMentionImages(
  mentions: ChatMessageMention[],
  canUseVision: boolean
) {
  return await Promise.all(
    mentions.map(async (mention) => {
      if (
        !canUseVision ||
        !mention.includeImage ||
        !mention.imageUrl ||
        mention.imageDataUrl
      )
        return mention;
      try {
        const response = await fetch(mention.imageUrl);
        if (!response.ok) throw new Error('Image request failed');
        const imageDataUrl = await downscaledDataUrl(await response.blob());
        return { ...mention, imageDataUrl, imageUnavailable: false };
      } catch {
        return { ...mention, imageUnavailable: true };
      }
    })
  );
}

export const useAiStore = defineStore('ai', () => {
  const workflowStore = useWorkflowStore();
  const comfyStore = useComfyStore();

  const config = ref<AiConfig>(normalizeAiConfig(DEFAULT_AI_CONFIG));
  const sessions = ref<ChatSession[]>([]);
  const activeSessionId = ref<string>('');
  const isDrawerOpen = ref(false);
  const modelsByProfile = ref<Record<string, OpenRouterModel[]>>({});
  const isLoadingModels = ref(false);
  const isGenerating = ref(false);
  const draftMentions = ref<ChatMessageMention[]>([]);
  const isLoaded = ref(false);
  let currentAbortController: AbortController | null = null;
  const approvals = new Map<
    string,
    {
      messageId: string;
      promise: Promise<ApprovalDecision>;
      resolve: (decision: ApprovalDecision) => void;
    }
  >();

  const activeProfile = computed(() => findProfile(config.value));
  const isConfigured = computed(() => isProfileConfigured(activeProfile.value));

  function modelsFor(profileId = activeProfile.value.id): OpenRouterModel[] {
    const profile = findProfile(config.value, profileId);
    return (
      modelsByProfile.value[profile.id] ??
      (profile.provider === 'openrouter' ? POPULAR_MODELS : [])
    );
  }

  const models = computed(() => modelsFor());

  function modelInfoFor(
    profile: AiProfile,
    modelId = profile.selectedModel
  ): OpenRouterModel | undefined {
    const listed = modelsFor(profile.id).find((m) => m.id === modelId);
    if (profile.provider === 'openrouter') return listed;
    if (!modelId) return;
    return {
      ...listed,
      id: modelId,
      name: listed?.name ?? modelId,
      architecture: {
        input_modalities: profile.visionSupport ? ['text', 'image'] : ['text']
      }
    };
  }

  function canReason(profile: AiProfile, modelId = profile.selectedModel) {
    return (
      profile.provider === 'openai-compatible' ||
      supportsReasoning(modelInfoFor(profile, modelId))
    );
  }

  function taskTarget(task: AiTask) {
    const target = resolveTask(config.value, task);
    return {
      ...target,
      modelInfo: modelInfoFor(target.profile, target.modelId)
    };
  }

  const activeSession = computed<ChatSession | undefined>(() => {
    if (sessions.value.length === 0) return;
    const found = sessions.value.find((s) => s.id === activeSessionId.value);
    return found || sessions.value[0];
  });

  const activeMessages = computed<ChatMessage[]>(() => {
    return activeSession.value?.messages || [];
  });

  const selectedModelInfo = computed(() => modelInfoFor(activeProfile.value));

  async function loadConfig() {
    try {
      const saved = await loadAppData<object>('ai_config');
      if (saved) config.value = normalizeAiConfig(saved);
    } catch (err) {
      console.warn('Failed to load AI config:', err);
    }
  }

  async function saveConfig() {
    try {
      await saveAppData('ai_config', config.value);
    } catch (err) {
      console.error('Failed to save AI config:', err);
    }
  }

  function addProfile(provider: AiProviderKind, base?: Partial<AiProfile>) {
    const profile = createAiProfile(provider, base);
    config.value.profiles.push(profile);
    config.value.activeProfileId = profile.id;
    void saveConfig();
    void refreshModels(false, profile.id);
    return profile;
  }

  function duplicateProfile(id: string) {
    const source = findProfile(config.value, id);
    return addProfile(source.provider, {
      ...source,
      name: `${source.name} copy`
    });
  }

  function removeProfile(id: string) {
    if (config.value.profiles.length <= 1) return;
    config.value.profiles = config.value.profiles.filter((p) => p.id !== id);
    for (const override of Object.values(config.value.overrides)) {
      if (override.profileId === id) {
        override.profileId = '';
        override.model = '';
      }
    }
    if (config.value.activeProfileId === id)
      config.value.activeProfileId = config.value.profiles[0].id;
    delete modelsByProfile.value[id];
    void saveConfig();
  }

  function setActiveProfile(id: string) {
    if (!config.value.profiles.some((p) => p.id === id)) return;
    config.value.activeProfileId = id;
    void saveConfig();
    if (!modelsByProfile.value[id]) void refreshModels(false, id);
  }

  function setTaskModel(task: AiTask, modelId: string) {
    const override = config.value.overrides[task];
    if (override.profileId || override.model) override.model = modelId;
    else activeProfile.value.selectedModel = modelId;
    void saveConfig();
  }

  async function loadChatSessions() {
    try {
      const saved = await loadAppData<ChatSession[]>('chat_sessions');
      if (Array.isArray(saved) && saved.length > 0) {
        // Sanitize any legacy inspect_current_prompt that might have been saved as 'pending'
        saved.forEach((s) => sanitizeLegacySessionInvocations(s));
        sessions.value = saved;
        if (
          !activeSessionId.value ||
          !sessions.value.some((s) => s.id === activeSessionId.value)
        ) {
          activeSessionId.value = sessions.value[0].id;
        }
      } else {
        createSession('New Chat');
      }
    } catch (err) {
      console.warn('Failed to load chat sessions:', err);
      if (sessions.value.length === 0) {
        createSession('New Chat');
      }
    }
  }

  async function saveChatSessions() {
    try {
      // Serialize sessions, ensuring not to save transient state
      await saveAppData('chat_sessions', sessions.value);
    } catch (err) {
      console.error('Failed to save chat sessions to chat.dat:', err);
    }
  }

  function createSession(title = 'New Chat'): ChatSession {
    const newSession = reactive<ChatSession>({
      id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: []
    });
    sessions.value.unshift(newSession);
    activeSessionId.value = newSession.id;
    void saveChatSessions();
    return newSession;
  }

  async function generateSessionTitle(session: ChatSession, text: string) {
    const fallback = session.title;
    try {
      const title = await generateChatTitle(config.value, text);
      // Only apply if the user hasn't renamed the session meanwhile
      if (title && session.title === fallback) {
        session.title = title;
        void saveChatSessions();
      }
    } catch (err) {
      console.warn('Failed to auto-generate session title:', err);
    }
  }

  function switchSession(id: string) {
    if (sessions.value.some((s) => s.id === id)) {
      activeSessionId.value = id;
    }
  }

  function deleteSession(id: string) {
    if (
      sessions.value
        .find((s) => s.id === id)
        ?.messages.some((m) =>
          [...approvals.values()].some((a) => a.messageId === m.id)
        )
    )
      stopGeneration();
    const index = sessions.value.findIndex((s) => s.id === id);
    if (index !== -1) {
      sessions.value.splice(index, 1);
      if (sessions.value.length === 0) {
        createSession('New Chat');
      } else if (activeSessionId.value === id) {
        activeSessionId.value = sessions.value[0].id;
      }
      void saveChatSessions();
    }
  }

  function renameSession(id: string, newTitle: string) {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    const session = sessions.value.find((s) => s.id === id);
    if (session) {
      session.title = trimmed;
      session.updatedAt = Date.now();
      void saveChatSessions();
    }
  }

  function clearAllSessions() {
    stopGeneration();
    sessions.value = [];
    createSession('New Chat');
  }

  function deleteMessage(messageId: string) {
    const session = activeSession.value;
    if (!session) return;
    const index = session.messages.findIndex(
      (message) => message.id === messageId
    );
    if (index === -1) return;
    if (isGenerating.value) stopGeneration();
    const message = session.messages[index];
    const nextUserIndex =
      message.role === 'user'
        ? session.messages.findIndex(
            (candidate, candidateIndex) =>
              candidateIndex > index && candidate.role === 'user'
          )
        : index + 1;
    session.messages.splice(
      index,
      nextUserIndex === -1
        ? session.messages.length - index
        : nextUserIndex - index
    );
    session.updatedAt = Date.now();
    void saveChatSessions();
  }

  async function editMessageAndRegenerate(messageId: string, content: string) {
    const session = activeSession.value;
    const text = content.trim();
    if (!session || !text || isGenerating.value) return;
    if (!isConfigured.value)
      throw new Error(missingConfigMessage(activeProfile.value));
    const index = session.messages.findIndex(
      (message) => message.id === messageId && message.role === 'user'
    );
    if (index === -1) return;
    const attachments = session.messages[index].attachments ?? [];
    const mentions = session.messages[index].mentions ?? [];
    session.messages.splice(index);
    await sendMessage(text, attachments, mentions);
  }

  async function refreshModels(force = false, profileId?: string) {
    const profile = findProfile(config.value, profileId);
    isLoadingModels.value = true;
    try {
      const list = await fetchAvailableModels(profile, force);
      if (list.length > 0) modelsByProfile.value[profile.id] = list;
    } catch (err) {
      console.warn('Error refreshing models:', err);
    } finally {
      isLoadingModels.value = false;
    }
  }

  function stopGeneration() {
    if (currentAbortController) {
      currentAbortController.abort();
      currentAbortController = null;
    }
  }

  function addDraftMention(mention: ChatMessageMention) {
    const existing = draftMentions.value.findIndex(
      (item) =>
        item.source === mention.source && item.sourceId === mention.sourceId
    );
    if (existing === -1) {
      draftMentions.value.push(mention);
    } else {
      draftMentions.value[existing] = {
        ...mention,
        includeImage: draftMentions.value[existing].includeImage
      };
    }
  }

  function removeDraftMention(id: string) {
    draftMentions.value = draftMentions.value.filter(
      (mention) => mention.id !== id
    );
  }

  function toggleDraftMentionImage(id: string) {
    const mention = draftMentions.value.find((item) => item.id === id);
    if (mention) mention.includeImage = !mention.includeImage;
  }

  function clearDraftMentions() {
    draftMentions.value = [];
  }

  async function sendMessage(
    text: string,
    attachments: ChatMessageAttachment[] = [],
    mentions: ChatMessageMention[] = []
  ) {
    if (isGenerating.value) return;
    if (!isConfigured.value) {
      throw new Error(missingConfigMessage(activeProfile.value));
    }

    let session = activeSession.value;
    if (!session) {
      session = createSession();
    }

    const preparedMentions = await prepareMentionImages(
      mentions,
      supportsVision(selectedModelInfo.value)
    );
    const userMessageId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-user`;
    const userMsg: ChatMessage = {
      id: userMessageId,
      role: 'user',
      content: text,
      createdAt: Date.now(),
      attachments: attachments.length > 0 ? [...attachments] : undefined,
      mentions: preparedMentions.length > 0 ? preparedMentions : undefined
    };
    session.messages.push(userMsg);
    session.updatedAt = Date.now();

    if (
      session.messages.filter((m) => m.role === 'user').length === 1 &&
      session.title === 'New Chat'
    ) {
      session.title = text.trim().slice(0, 32) || 'Prompt Session';
      void generateSessionTitle(session, text);
    }

    const assistantMessageId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-assistant`;
    const assistantMsg = reactive<ChatMessage>({
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      parts: [],
      createdAt: Date.now(),
      toolInvocations: [],
      reasoning: '',
      currentStep: 'thinking'
    });
    session.messages.push(assistantMsg);

    isGenerating.value = true;
    currentAbortController = new AbortController();
    const signal = currentAbortController.signal;

    try {
      const profile = activeProfile.value;
      const model = getLanguageModel(
        profile,
        profile.selectedModel,
        selectedModelInfo.value
      );
      const systemPrompt = buildAssistantSystemPrompt(
        profileInstructions(config.value, workflowStore.profile).assistant,
        workflowStore.profile,
        buildPromptStudioContext(workflowStore)
      );

      const getOrCreateInvocation = (
        id: string,
        name: ToolName,
        args: Record<string, unknown> = {},
        state: ToolInvocation['state'] = 'building'
      ) => {
        const existing = assistantMsg.toolInvocations?.find(
          (invocation) => invocation.id === id
        );
        if (existing) {
          existing.name = name;
          existing.args = args;
          existing.state = state;
          return existing;
        }
        const invocation = reactive<ToolInvocation>({
          id,
          name,
          args,
          state,
          timestamp: Date.now()
        });
        assistantMsg.toolInvocations?.push(invocation);
        assistantMsg.parts?.push({ type: 'tool', invocation });
        return invocation;
      };
      let approvalTail = Promise.resolve();

      const coreMessages = toModelMessages(
        session.messages.slice(0, -1),
        supportsVision(selectedModelInfo.value)
      );

      const executeStudioTool = async (
        name:
          | 'inject_positive_prompt'
          | 'inject_negative_prompt'
          | 'queue_generation',
        input: { prompt?: string; reason?: string },
        toolCallId: string
      ) => {
        signal.throwIfAborted();
        if (typeof input.prompt === 'string')
          input = { ...input, prompt: normalizePromptLineBreaks(input.prompt) };
        const inv = getOrCreateInvocation(
          toolCallId,
          name,
          input,
          config.value.autoApply ? 'pending' : 'building'
        );
        let releaseApproval = NOOP;
        try {
          let decision: ApprovalDecision = { action: 'accept' };
          if (!config.value.autoApply) {
            const previousApproval = approvalTail;
            approvalTail = new Promise<void>((resolve) => {
              releaseApproval = resolve;
            });
            await previousApproval;
            signal.throwIfAborted();
            inv.state = 'pending';
            assistantMsg.currentStep = 'awaiting_approval';
            let resolveDecision!: (value: ApprovalDecision) => void;
            const promise = new Promise<ApprovalDecision>((resolve) => {
              resolveDecision = resolve;
            });
            const abort = () => finish({ action: 'decline' });
            const finish = (value: ApprovalDecision) => {
              signal.removeEventListener('abort', abort);
              resolveDecision(value);
            };
            approvals.set(toolCallId, {
              messageId: assistantMsg.id,
              promise,
              resolve: finish
            });
            signal.addEventListener('abort', abort, { once: true });
            decision = await promise;
          }
          signal.throwIfAborted();
          inv.note = decision.note;
          if (decision.action === 'decline') {
            inv.state = 'rejected';
            return {
              status: 'rejected_by_user',
              note: decision.note || '',
              applied: false
            };
          }
          if (name !== 'queue_generation' && typeof input.prompt !== 'string')
            throw new Error('Prompt text is required');
          if (
            name === 'inject_positive_prompt' &&
            typeof input.prompt === 'string' &&
            !workflowStore.applyLayoutDraft(input.prompt)
          )
            workflowStore.positivePrompt = input.prompt;
          if (
            name === 'inject_negative_prompt' &&
            typeof input.prompt === 'string'
          )
            workflowStore.negativePrompt = input.prompt;
          inv.state = name === 'queue_generation' ? 'pending' : 'applied';
          if (name === 'queue_generation') {
            assistantMsg.currentStep = 'queueing';
            const promptId = await comfyStore.queueGeneration(
              workflowStore.getFullWorkflowState()
            );
            inv.state = promptId
              ? 'queued'
              : name === 'queue_generation'
                ? 'rejected'
                : 'applied';
            if (!promptId) return { status: 'generation_failed' };
            const image = await comfyStore.waitForGeneration(promptId, signal);
            return {
              status: 'generation_completed',
              prompt: input.prompt,
              image
            };
          }
          return {
            status: 'applied',
            prompt: input.prompt,
            message:
              'The prompt is applied and already displayed in the injection card. Confirm briefly without repeating the prompt. This has not generated an image; continue to generation only if the user requested it.'
          };
        } catch (error) {
          if (
            inv.state === 'building' ||
            inv.state === 'pending' ||
            inv.state === 'queued'
          )
            inv.state = 'rejected';
          throw error;
        } finally {
          releaseApproval();
          approvals.delete(toolCallId);
          void saveChatSessions();
        }
      };

      const isMoss = workflowStore.profile === 'moss';
      const tools = {
        inspect_current_prompt: tool({
          description: isMoss
            ? 'Inspect the currently active positive and negative prompts in the studio. An active layout is returned as a Layout draft.'
            : 'Inspect the currently active positive and negative prompts in the studio.',
          inputSchema: z.object({}),
          execute: async () => {
            const layout = isMoss ? mossLayoutToDraft(workflowStore) : null;
            return {
              ...buildPromptStudioContext(workflowStore),
              positivePrompt: workflowStore.positivePrompt || '',
              negativePrompt: workflowStore.negativePrompt || '',
              ...(layout ? { layout } : {})
            };
          }
        }),

        search_animadex: tool({
          description:
            'Search the Animadex catalogue for characters, artists, or copyrights/series. Character results are reference data only: tags may be accurate but incomplete, may cover only basic appearance such as hair or eye color while omitting clothing and other details, or may be empty. Never treat an omitted tag as proof that the character lacks that feature.',
          inputSchema: z.object({
            query: z.string().min(1).describe('Search text'),
            category: z
              .enum(['characters', 'artists', 'copyrights'])
              .default('characters'),
            page: z.number().int().positive().default(1)
          }),
          execute: ({ query, category, page }) => {
            if (category === 'artists')
              return searchArtists({ q: query, page, sort: 'count' });
            if (category === 'copyrights')
              return searchCopyrights({ q: query, page, sort: 'count' });
            return searchCharacters({ q: query, page, sort: 'count' });
          }
        }),

        ...characterDataTools,

        ...mossCatalogTools,

        retrieve_animadex_tag_by_id: tool({
          description:
            'Retrieve a character trigger and available core tags from Animadex using its exact slug/ID. Treat the result only as a reference: tags may be accurate but incomplete, may describe only basic appearance while omitting clothing and other details, or may be empty. Never present missing tags as a complete character description or infer that omitted features are absent.',
          inputSchema: z.object({
            id: z.string().min(1).describe('Exact Animadex character slug/ID')
          }),
          execute: async ({ id }) => {
            const normalizedId = id.trim().toLowerCase();
            const response = await searchCharacters({
              character: [id.trim()],
              page: 1,
              sort: 'count'
            });
            const character = response.results.find(
              (item) => item.slug.toLowerCase() === normalizedId
            );
            if (!character)
              throw new Error(`Animadex character not found: ${id}`);
            return {
              id: character.slug,
              name: character.name,
              copyright: character.copyright_name,
              trigger: character.trigger,
              tags: character.tags,
              url: character.url
            };
          }
        }),

        inject_positive_prompt: tool({
          description: `Use only when the user asks to apply a prompt, edit the current studio prompt, or create an image. Requests to write, draft, or create prompt text alone are text-only. Inspect the current prompt before editing it.${isMoss ? ' A Layout draft JSON object replaces the layout boxes, the scene caption, and the canvas size.' : ''} The UI displays the full prompt and handles approval. After success, confirm briefly without repeating it. Wait for this result before calling generation.`,
          inputSchema: z.object({
            prompt: z
              .string()
              .describe(
                'Complete positive prompt containing only drawable detail, readable without the character research, earlier prompt, or request'
              ),
            reason: z
              .string()
              .optional()
              .describe('Stylistic enhancements or creative rationale')
          }),
          execute: (input, { toolCallId }) =>
            executeStudioTool('inject_positive_prompt', input, toolCallId)
        }),

        inject_negative_prompt: tool({
          description:
            'Change only the negative prompt, and only when the user explicitly requests a negative prompt change. Generic prompt improvements must use the positive prompt capability and preserve the current negative prompt. The UI displays the full prompt and handles approval; after success, confirm briefly without repeating it.',
          inputSchema: z.object({
            prompt: z.string().describe('New or enhanced negative prompt text'),
            reason: z
              .string()
              .optional()
              .describe('Negative blocker adjustments or rationale')
          }),
          execute: (input, { toolCallId }) =>
            executeStudioTool('inject_negative_prompt', input, toolCallId)
        }),

        queue_generation: tool({
          description:
            'Use when the user requests image generation, not merely prompt preparation. Delegate the current workflow to ComfyUI and wait for that exact job to finish. If the requested scene needs a prompt update, call injection first and wait for its successful result in a separate step; never queue alongside an unresolved or rejected injection. The completed result includes the generated image so you can briefly report completion without repeating the prompt.',
          inputSchema: z.object({
            reason: z
              .string()
              .optional()
              .describe('Reason for queueing generation')
          }),
          execute: (input, { toolCallId }) =>
            executeStudioTool('queue_generation', input, toolCallId)
        }),

        search_character_library: tool({
          description:
            "Search the user's local Character Library for custom, user-verified character definitions. Results here are always more reliable than Animadex for clothing, accessories, and detailed appearance tags. Prefer these results over Animadex when both are available for the same character. Entries may include user-written notes (personality, canon outfits, poses, things to avoid) — treat notes as authoritative extra context beyond the tags.",
          inputSchema: z.object({
            query: z
              .string()
              .min(1)
              .describe(
                'Character name, series, trigger tag, or any tag keyword to search for'
              )
          }),
          execute: async ({ query }) => {
            try {
              const entries =
                await LibraryService.listItems<CharacterData>('characters');
              const results = searchCharacterEntries(entries, query)
                .slice(0, 8)
                .map((item) => ({
                  name: item.name,
                  series: item.data.series,
                  trigger: item.data.trigger,
                  tags: item.data.tags,
                  source: item.data.source ?? 'local',
                  description: item.description,
                  notes: item.data.notes
                }));

              if (results.length === 0) {
                return {
                  found: false,
                  message:
                    'No characters found in your local library for that query. Try searching Animadex instead.'
                };
              }

              return {
                found: true,
                source: 'local_character_library',
                note: 'These are user-verified character definitions. Tags here are considered more complete and accurate than Animadex. Use the notes field for details beyond tags.',
                results
              };
            } catch (err) {
              return { found: false, error: String(err) };
            }
          }
        })
      };

      const result = streamText({
        model,
        system: systemPrompt,
        messages: limitChatContext(
          coreMessages,
          Math.min(
            profile.contextTokenLimit,
            selectedModelInfo.value?.context_length ?? profile.contextTokenLimit
          )
        ),
        tools,
        ...samplingOptions(profile),
        stopWhen: isStepCount(Math.max(1, config.value.maxToolSteps)),
        abortSignal: currentAbortController.signal
      });

      for await (const part of result.fullStream) {
        if (!assistantMsg.parts) assistantMsg.parts = [];
        const lastPart = assistantMsg.parts.at(-1);
        if (
          lastPart?.type === 'reasoning' &&
          [
            'reasoning-end',
            'text-start',
            'text-delta',
            'tool-input-start',
            'tool-call',
            'finish-step'
          ].includes(part.type)
        ) {
          lastPart.isComplete = true;
        }

        if (part.type === 'text-delta') {
          assistantMsg.content += part.text;
          assistantMsg.currentStep = 'responding';
          appendTextPart(assistantMsg.parts, part.text);
        } else if (part.type === 'reasoning-delta') {
          if (part.text) {
            assistantMsg.reasoning = (assistantMsg.reasoning || '') + part.text;
            appendReasoningPart(assistantMsg.parts, part.text);
          }
          assistantMsg.currentStep = 'thinking';
        } else if (part.type === 'tool-input-start') {
          const toolName = part.toolName as ToolName;
          getOrCreateInvocation(part.id, toolName);
          assistantMsg.currentStep =
            toolName === 'inspect_current_prompt'
              ? 'inspecting'
              : READ_ONLY_TOOLS.includes(toolName)
                ? 'searching'
                : toolName === 'queue_generation'
                  ? 'queueing'
                  : 'injecting';
        } else if (part.type === 'tool-call') {
          const toolName = part.toolName as ToolName;
          if (!READ_ONLY_TOOLS.includes(toolName)) {
            const approval = approvals.get(part.toolCallId);
            assistantMsg.currentStep = approval
              ? 'awaiting_approval'
              : assistantMsg.currentStep;
            await approval?.promise;
            continue;
          }
          assistantMsg.currentStep =
            toolName === 'inspect_current_prompt' ? 'inspecting' : 'searching';
          getOrCreateInvocation(
            part.toolCallId,
            toolName,
            'input' in part && part.input
              ? (part.input as Record<string, unknown>)
              : {},
            'applied'
          );
        } else if (part.type === 'tool-result') {
          const existing = assistantMsg.toolInvocations?.find(
            (t) => t.id === part.toolCallId
          );
          if (existing) {
            existing.result = 'output' in part ? part.output : undefined;
            existing.state = READ_ONLY_TOOLS.includes(existing.name)
              ? 'applied'
              : existing.state;
          }
          const partTool = assistantMsg.parts.find(
            (p) => p.type === 'tool' && p.invocation.id === part.toolCallId
          );
          if (partTool && partTool.type === 'tool') {
            partTool.invocation.result =
              'output' in part ? part.output : undefined;
            partTool.invocation.state = READ_ONLY_TOOLS.includes(
              partTool.invocation.name
            )
              ? 'applied'
              : partTool.invocation.state;
          }
          assistantMsg.currentStep = 'tool_completed';
        } else if (part.type === 'tool-error') {
          const failed = assistantMsg.toolInvocations?.find(
            (t) => t.id === part.toolCallId
          );
          if (failed) failed.state = 'rejected';
          assistantMsg.currentStep = 'tool_completed';
        } else if (part.type === 'error') {
          throw part.error;
        } else if (part.type === 'finish' && part.finishReason === 'length') {
          const cutOffNotice = `\n\n*(${cutOffMessage(profile.maxOutputTokens)})*`;
          assistantMsg.content += cutOffNotice;
          appendTextPart(assistantMsg.parts, cutOffNotice);
        }
      }
    } catch (err: unknown) {
      if (!assistantMsg.parts) assistantMsg.parts = [];
      if (err instanceof Error && err.name === 'AbortError') {
        const stopNotice = '\n\n*(Generation stopped)*';
        assistantMsg.content += stopNotice;
        appendTextPart(assistantMsg.parts, stopNotice);
      } else {
        const errorMsg =
          err instanceof Error
            ? err.message
            : typeof err === 'string'
              ? err
              : JSON.stringify(err) || 'Unknown error';
        const errNotice = `\n\n**Error:** ${errorMsg}`;
        assistantMsg.content += errNotice;
        appendTextPart(assistantMsg.parts, errNotice);
      }
    } finally {
      for (const part of assistantMsg.parts ?? []) {
        if (part.type === 'reasoning') part.isComplete = true;
      }
      for (const invocation of assistantMsg.toolInvocations ?? []) {
        if (
          READ_ONLY_TOOLS.includes(invocation.name) &&
          invocation.result === undefined
        )
          invocation.state = 'rejected';
      }
      assistantMsg.currentStep = 'done';
      isGenerating.value = false;
      currentAbortController = null;
      session.updatedAt = Date.now();
      void saveChatSessions();
    }
  }

  function resolveApproval(
    messageId: string,
    toolId: string,
    decision: ApprovalDecision
  ) {
    const approval = approvals.get(toolId);
    if (!approval || approval.messageId !== messageId) return;
    approvals.delete(toolId);
    approval.resolve(decision);
  }

  function applyToolInvocation(messageId: string, toolId: string) {
    resolveApproval(messageId, toolId, { action: 'accept' });
  }

  function rejectToolInvocation(messageId: string, toolId: string, note = '') {
    resolveApproval(messageId, toolId, {
      action: 'decline',
      note: note.trim()
    });
  }

  async function init() {
    await Promise.all([loadConfig(), loadChatSessions()]);
    isLoaded.value = true;
    void refreshModels();
  }

  void init();

  return {
    config,
    sessions,
    activeSessionId,
    activeSession,
    activeMessages,
    isDrawerOpen,
    models,
    isLoadingModels,
    isGenerating,
    draftMentions,
    isLoaded,
    activeProfile,
    isConfigured,
    selectedModelInfo,
    modelsFor,
    modelInfoFor,
    canReason,
    taskTarget,
    init,
    loadConfig,
    saveConfig,
    addProfile,
    duplicateProfile,
    removeProfile,
    setActiveProfile,
    setTaskModel,
    loadChatSessions,
    saveChatSessions,
    createSession,
    switchSession,
    deleteSession,
    renameSession,
    clearAllSessions,
    deleteMessage,
    editMessageAndRegenerate,
    refreshModels,
    sendMessage,
    stopGeneration,
    addDraftMention,
    removeDraftMention,
    toggleDraftMentionImage,
    clearDraftMentions,
    applyToolInvocation,
    rejectToolInvocation
  };
});
