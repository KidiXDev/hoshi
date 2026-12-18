/** @vitest-environment happy-dom */
import { invoke } from '@tauri-apps/api/core';
import { describe, expect, it, vi } from 'vitest';
import type { ChatSession } from '../types/ai';
import {
  inlineChatImages,
  pruneChatImages,
  storeChatImages
} from './chatImages';

vi.mock(import('@tauri-apps/api/core'), async (importOriginal) => ({
  ...(await importOriginal()),
  invoke: vi.fn()
}));

const DATA_URL = 'data:image/png;base64,iVBORw0KGgo=';

function session(dataUrl: string, mentionUrl?: string): ChatSession {
  return {
    id: 'session',
    title: 'Chat',
    createdAt: 0,
    updatedAt: 0,
    messages: [
      {
        id: 'message',
        role: 'user',
        content: 'look',
        createdAt: 0,
        attachments: [{ id: 'a', type: 'image/png', dataUrl }],
        mentions: mentionUrl
          ? [
              {
                id: 'm',
                source: 'booru',
                sourceId: '1',
                label: 'post',
                detail: '',
                metadata: '',
                imageDataUrl: mentionUrl,
                includeImage: true
              }
            ]
          : undefined
      }
    ]
  };
}

describe('storeChatImages', () => {
  it('replaces inline data URLs with stored image URLs', async () => {
    vi.mocked(invoke).mockResolvedValue('abc.png');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([1, 2, 3])))
    );
    const sessions = [session(DATA_URL, DATA_URL)];

    expect(await storeChatImages(sessions)).toBe(true);

    const message = sessions[0].messages[0];
    expect(message.attachments?.[0].dataUrl).toMatch(
      /koharu-chat.*\/abc\.png$/u
    );
    expect(message.mentions?.[0].imageDataUrl).toMatch(/\/abc\.png$/u);
    expect(invoke).toHaveBeenCalledWith(
      'chat_image_save',
      new Uint8Array([1, 2, 3])
    );
  });

  it('leaves already stored images alone', async () => {
    const sessions = [session('koharu-chat://localhost/abc.png')];

    expect(await storeChatImages(sessions)).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe('pruneChatImages', () => {
  it('keeps only images that sessions still reference', async () => {
    await pruneChatImages([
      session('koharu-chat://localhost/abc.png', DATA_URL)
    ]);

    expect(invoke).toHaveBeenCalledWith('chat_image_prune', {
      keep: ['abc.png']
    });
  });
});

describe('inlineChatImages', () => {
  it('turns stored images back into data URLs and drops missing ones', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('missing.png')
          ? new Response(null, { status: 404 })
          : new Response(new Blob(['x'], { type: 'image/png' }))
      )
    );

    const [message] = await inlineChatImages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'look' },
          { type: 'image', image: 'koharu-chat://localhost/abc.png' },
          { type: 'image', image: 'koharu-chat://localhost/missing.png' },
          { type: 'image', image: DATA_URL }
        ]
      }
    ]);

    expect(message.content).toEqual([
      { type: 'text', text: 'look' },
      { type: 'image', image: 'data:image/png;base64,eA==' },
      { type: 'image', image: DATA_URL }
    ]);
  });
});
