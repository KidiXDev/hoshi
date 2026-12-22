export type AiProviderKind = 'openrouter' | 'openai-compatible';

export type AiReasoningEffort =
  | 'default'
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh';

export interface AiProfile {
  id: string;
  name: string;
  provider: AiProviderKind;
  apiKey: string;
  baseUrl: string;
  selectedModel: string;
  temperature: number;
  topP: number | null;
  contextTokenLimit: number;
  maxOutputTokens: number;
  reasoningEffort: AiReasoningEffort;
  providerOverride: string;
  allowProviderFallbacks: boolean;
  visionSupport: boolean;
  customHeaders: string;
}

export type AiTask = 'title' | 'enhancer' | 'character';

interface AiTaskOverride {
  profileId: string;
  model: string;
}

export interface AiConfig {
  profiles: AiProfile[];
  activeProfileId: string;
  overrides: Record<AiTask, AiTaskOverride>;
  maxToolSteps: number;
  customSystemPrompt: string;
  enhancerSystemPrompt?: string;
  mossCustomSystemPrompt?: string;
  mossEnhancerSystemPrompt?: string;
  enhancerUsesAssistantInstruction?: boolean;
  autoApply: boolean;
  aiNormalization: boolean;
}

interface OpenRouterModelArchitecture {
  modality?: string;
  input_modalities?: string[];
  output_modalities?: string[];
  tokenizer?: string;
}

interface OpenRouterModelPricing {
  prompt?: string;
  completion?: string;
  image?: string;
  request?: string;
}

export interface OpenRouterModel {
  id: string;
  name: string;
  description?: string;
  context_length?: number;
  pricing?: OpenRouterModelPricing;
  architecture?: OpenRouterModelArchitecture;
  supported_parameters?: string[];
}

export type ToolName =
  | 'inspect_current_prompt'
  | 'search_animadex'
  | 'retrieve_animadex_tag_by_id'
  | 'search_character_library'
  | 'search_character_data'
  | 'roll_character_look'
  | 'search_moss_catalog'
  | 'inject_positive_prompt'
  | 'inject_negative_prompt'
  | 'queue_generation';

export interface ToolInvocation {
  id: string;
  name: ToolName;
  args: Record<string, unknown>;
  state: 'building' | 'pending' | 'applied' | 'queued' | 'rejected';
  result?: unknown;
  note?: string;
  timestamp: number;
}

export interface ChatMessageAttachment {
  id: string;
  name?: string;
  type: string;
  dataUrl: string;
}

export interface ChatMessageMention {
  id: string;
  source: 'booru' | 'animadex-character' | 'library-character' | 'moss-catalog';
  sourceId: string;
  label: string;
  detail: string;
  metadata: string;
  imageUrl?: string;
  imageDataUrl?: string;
  includeImage: boolean;
  imageUnavailable?: boolean;
}

type AgentStep =
  | 'thinking'
  | 'inspecting'
  | 'searching'
  | 'injecting'
  | 'awaiting_approval'
  | 'queueing'
  | 'tool_completed'
  | 'responding'
  | 'done';

export type ChatMessagePart =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string; isComplete?: boolean }
  | { type: 'tool'; invocation: ToolInvocation };

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  parts?: ChatMessagePart[];
  createdAt: number;
  attachments?: ChatMessageAttachment[];
  mentions?: ChatMessageMention[];
  toolInvocations?: ToolInvocation[];
  reasoning?: string;
  currentStep?: AgentStep;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}
