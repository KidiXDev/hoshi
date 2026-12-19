import { invoke } from '@tauri-apps/api/core';
import { customSchemeUrl } from '../lib/customScheme';
import type { ChatMessageMention, ChatSession } from '../types/ai';
import type { ModelMessage } from '../utils/aiHistory';
import { blobToDataUrl, downscaledDataUrl } from '../utils/imageFiles';

const CHAT_IMAGE_SCHEME = 'koharu-chat';

function storedImageId(url: string): string | null {
  return url.includes(`${CHAT_IMAGE_SCHEME}:`) ||
    url.includes(`${CHAT_IMAGE_SCHEME}.localhost`)
    ? (url.split('/').pop() ?? null)
    : null;
}

async function storeImage(dataUrl: string): Promise<string> {
  const bytes = new Uint8Array(await (await fetch(dataUrl)).arrayBuffer());
  const id = await invoke<string>('chat_image_save', bytes);
  return customSchemeUrl(CHAT_IMAGE_SCHEME, id);
}

function imageSlots(sessions: ChatSession[]) {
  return sessions.flatMap((session) =>
    session.messages.flatMap((message) => [
      ...(message.attachments ?? []).map((attachment) => ({
        get: () => attachment.dataUrl,
        set: (url: string) => {
          attachment.dataUrl = url;
        }
      })),
      ...(message.mentions ?? []).map((mention) => ({
        get: () => mention.imageDataUrl ?? '',
        set: (url: string) => {
          mention.imageDataUrl = url;
        }
      }))
    ])
  );
}

export async function storeChatImages(sessions: ChatSession[]) {
  let changed = false;
  for (const slot of imageSlots(sessions)) {
    if (!slot.get().startsWith('data:')) continue;
    slot.set(await storeImage(slot.get()));
    changed = true;
  }
  return changed;
}

export function pruneChatImages(sessions: ChatSession[]) {
  const keep = imageSlots(sessions).flatMap((slot) => {
    const id = storedImageId(slot.get());
    return id ? [id] : [];
  });
  return invoke('chat_image_prune', { keep });
}

async function inlineImage(url: string): Promise<string | null> {
  if (!storedImageId(url)) return url;
  const response = await fetch(url).catch(() => null);
  return response?.ok ? blobToDataUrl(await response.blob()) : null;
}

export function inlineChatImages(messages: ModelMessage[]) {
  return Promise.all(
    messages.map(async (message): Promise<ModelMessage> => {
      if (message.role !== 'user' || typeof message.content === 'string')
        return message;
      const parts = await Promise.all(
        message.content.map(async (part) => {
          if (part.type !== 'image') return part;
          const image = await inlineImage(part.image);
          return image ? { type: 'image' as const, image } : null;
        })
      );
      return {
        role: 'user',
        content: parts.filter((part) => part !== null)
      };
    })
  );
}

export async function prepareMentionImages(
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
