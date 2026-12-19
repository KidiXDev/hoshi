import { ComfyApi } from '@/services/comfyApi';
import { useLauncherStore } from '@/stores/launcherStore';
import { imageExtension, isImageFile } from '@/utils/imageFiles';
import { ref } from 'vue';

export function useInputImageUpload() {
  const launcherStore = useLauncherStore();
  const isUploading = ref(false);
  const errorMessage = ref('');

  function showError(error: unknown) {
    errorMessage.value = error instanceof Error ? error.message : String(error);
  }

  async function uploadBlob(
    blob: Blob,
    name: string
  ): Promise<string | undefined> {
    isUploading.value = true;
    errorMessage.value = '';
    try {
      const uploaded = await ComfyApi.uploadImage(
        launcherStore.config.serverUrl,
        blob,
        name
      );
      return uploaded.name;
    } catch (error) {
      showError(error);
    } finally {
      isUploading.value = false;
    }
  }

  async function uploadImageFile(file: File | undefined, prefix = 'koharu') {
    if (!file) return;
    if (!isImageFile(file)) {
      errorMessage.value = 'Please choose an image file.';
      return;
    }
    return uploadBlob(
      file,
      `${prefix}-${crypto.randomUUID()}${imageExtension(file)}`
    );
  }

  return { isUploading, errorMessage, showError, uploadBlob, uploadImageFile };
}
