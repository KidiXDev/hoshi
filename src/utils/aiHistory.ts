import type { ChatMessagePart, ChatSession, ChatMessage } from '@/types/ai';
import { mentionReference } from './aiMentions';

export const IMAGE_HISTORY_TURNS = 3;

type ModelPart =
  | { type: 'text'; text: string }
  | { type: 'image'; image: string };

export type ModelMessage =
  | { role: 'user'; content: string | ModelPart[] }
  | { role: 'assistant'; content: string };

function messageImages(message: ChatMessage, canUseVision: boolean) {
  const attachments = (message.attachments ?? []).map(
    (attachment) => attachment.dataUrl
  );
  const mentions = canUseVision
    ? (message.mentions ?? []).flatMap((mention) =>
        mention.includeImage && mention.imageDataUrl
          ? [mention.imageDataUrl]
          : []
      )
    : [];
  return [...attachments, ...mentions];
}

export function toModelMessages(
  messages: ChatMessage[],
  canUseVision: boolean,
  imageTurns = IMAGE_HISTORY_TURNS
): ModelMessage[] {
  const imageTurnIds = new Set(
    messages
      .filter(
        (message) =>
          message.role === 'user' &&
          messageImages(message, canUseVision).length > 0
      )
      .slice(-imageTurns)
      .map((message) => message.id)
  );
  return messages
    .filter((message) => message.role === 'user' || message.content.trim())
    .map((message): ModelMessage => {
      if (message.role !== 'user')
        return { role: 'assistant', content: message.content };
      const text = [
        message.content,
        ...(message.mentions ?? []).map((mention) => mentionReference(mention))
      ]
        .filter(Boolean)
        .join('\n\n');
      const images = messageImages(message, canUseVision);
      if (images.length === 0) return { role: 'user', content: text };
      if (!imageTurnIds.has(message.id))
        return {
          role: 'user',
          content: [
            text,
            `[${images.length} earlier image(s) omitted to save context]`
          ]
            .filter(Boolean)
            .join('\n\n')
        };
      return {
        role: 'user',
        content: [
          ...(text ? [{ type: 'text' as const, text }] : []),
          ...images.map((image) => ({ type: 'image' as const, image }))
        ]
      };
    });
}

export function sanitizeLegacySessionInvocations(session: ChatSession) {
  for (const msg of session.messages) {
    if (msg.toolInvocations) {
      for (const inv of msg.toolInvocations) {
        if (inv.state === 'pending' || inv.state === 'building')
          inv.state = 'rejected';
        if (inv.name === 'inspect_current_prompt') {
          inv.state = 'applied';
        }
      }
    }
    for (const part of msg.parts ?? []) {
      if (
        part.type === 'tool' &&
        (part.invocation.state === 'pending' ||
          part.invocation.state === 'building')
      )
        part.invocation.state = 'rejected';
    }
    // Synthesize chronological parts for legacy messages if not present
    if (!msg.parts || msg.parts.length === 0) {
      const parts: ChatMessagePart[] = [];
      if (msg.reasoning) {
        parts.push({
          type: 'reasoning',
          text: msg.reasoning,
          isComplete: true
        });
      }
      if (msg.toolInvocations && msg.toolInvocations.length > 0) {
        for (const inv of msg.toolInvocations) {
          parts.push({ type: 'tool', invocation: inv });
        }
      }
      if (msg.content) {
        parts.push({ type: 'text', text: msg.content });
      }
      msg.parts = parts;
    }
  }
}

export function limitChatContext<T extends { role: string; content: unknown }>(
  messages: T[],
  tokenLimit: number
): T[] {
  const characterBudget = Math.max(1, tokenLimit) * 4;
  let usedCharacters = 0;
  let startIndex = messages.length - 1;
  for (let index = messages.length - 1; index >= 0; index--) {
    const content = messages[index].content;
    const characterCount =
      typeof content === 'string'
        ? content.length
        : JSON.stringify(content).length;
    if (
      index < messages.length - 1 &&
      usedCharacters + characterCount > characterBudget
    )
      break;
    usedCharacters += characterCount;
    startIndex = index;
  }
  while (
    startIndex < messages.length - 1 &&
    messages[startIndex].role !== 'user'
  )
    startIndex++;
  return messages.slice(startIndex);
}
