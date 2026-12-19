import { LibraryService } from '@/services/libraryService';
import { useComfyStore } from '@/stores/comfyStore';
import { computed, ref } from 'vue';

export function useGeneratedImageThumbnail(idPrefix: string) {
  const comfyStore = useComfyStore();
  const imageUrl = computed(() => comfyStore.lastGeneratedImage?.url ?? '');
  const useImage = ref(false);

  async function saveThumbnail(): Promise<string | undefined> {
    if (!useImage.value || !imageUrl.value) return undefined;
    try {
      return await LibraryService.saveThumbnailFromUrl(
        `${idPrefix}-${Date.now()}`,
        imageUrl.value
      );
    } catch (err) {
      console.warn('Could not save generated image as thumbnail:', err);
      return undefined;
    }
  }

  return { imageUrl, useImage, saveThumbnail };
}
