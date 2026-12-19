import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LibraryService } from '../services/libraryService';
import { useComfyStore } from '../stores/comfyStore';
import type { WorkflowState } from '../types/workflow';
import { useGeneratedImageThumbnail } from './useGeneratedImageThumbnail';

const IMAGE_URL = 'http://127.0.0.1:8188/view?filename=a.png';

function setGeneratedImage(url: string) {
  useComfyStore().lastGeneratedImage = {
    url,
    filename: 'a.png',
    subfolder: '',
    type: 'output',
    promptId: 'p1',
    workflowState: {} as WorkflowState,
    durationMs: 0
  };
}

describe('useGeneratedImageThumbnail', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('saves nothing until the option is checked', async () => {
    setGeneratedImage(IMAGE_URL);
    const save = vi.spyOn(LibraryService, 'saveThumbnailFromUrl');
    const { saveThumbnail } = useGeneratedImageThumbnail('prompt-preset');

    expect(await saveThumbnail()).toBeUndefined();
    expect(save).not.toHaveBeenCalled();
  });

  it('saves nothing when no image was generated', async () => {
    const save = vi.spyOn(LibraryService, 'saveThumbnailFromUrl');
    const { useImage, saveThumbnail } =
      useGeneratedImageThumbnail('prompt-preset');
    useImage.value = true;

    expect(await saveThumbnail()).toBeUndefined();
    expect(save).not.toHaveBeenCalled();
  });

  it('stores the latest generated image as the thumbnail', async () => {
    setGeneratedImage(IMAGE_URL);
    const save = vi
      .spyOn(LibraryService, 'saveThumbnailFromUrl')
      .mockResolvedValue('thumb-1');
    const { useImage, saveThumbnail } =
      useGeneratedImageThumbnail('lora-preset');
    useImage.value = true;

    expect(await saveThumbnail()).toBe('thumb-1');
    expect(save).toHaveBeenCalledWith(
      expect.stringMatching(/^lora-preset-\d+$/u),
      IMAGE_URL
    );
  });

  it('saves the preset without a thumbnail when storing the image fails', async () => {
    setGeneratedImage(IMAGE_URL);
    vi.spyOn(LibraryService, 'saveThumbnailFromUrl').mockRejectedValue(
      new Error('offline')
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { useImage, saveThumbnail } =
      useGeneratedImageThumbnail('prompt-preset');
    useImage.value = true;

    expect(await saveThumbnail()).toBeUndefined();
  });
});
