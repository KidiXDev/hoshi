<script setup lang="ts">
import StudioBatchProgress from '@/components/layout/StudioBatchProgress.vue';
import StudioFooter from '@/components/layout/StudioFooter.vue';
import StudioItemStatus from '@/components/layout/StudioItemStatus.vue';
import StudioToolbar from '@/components/layout/StudioToolbar.vue';
import StudioViewportToolbar from '@/components/layout/StudioViewportToolbar.vue';
import { useImageClipboard } from '@/composables/useImageClipboard';
import StudioLayout from '@/components/layout/StudioLayout.vue';
import { resolveDynamicPromptWithSeed } from '@/utils/dynamicPrompt';
import ImageBatchQueue from '@/components/common/ImageBatchQueue.vue';
import ImageComparison from '@/components/common/ImageComparison.vue';
import { useBatchRunner } from '@/composables/useBatchRunner';
import { useImageBatch } from '@/composables/useImageBatch';
import { useImageDropZone } from '@/composables/useImageDropZone';
import { saveImage } from '@/composables/useSaveImage';
import type { ImageComparisonMode } from '@/types/imageBatch';
import { resolveSeed } from '@/utils/seed';
import { computed, ref, useTemplateRef } from 'vue';
import { ScanFace, WandSparkles } from '@lucide/vue';
import ImageDropOverlay from '@/components/common/ImageDropOverlay.vue';
import ImageDropzone from '@/components/common/ImageDropzone.vue';
import ImageMetadataBar from '@/components/common/ImageMetadataBar.vue';
import StatusDot from '@/components/layout/StatusDot.vue';
import FaceDetailerSection from '@/components/template/FaceDetailerSection.vue';
import { buildFaceDetailerPrompt } from '../services/faceDetailerWorkflow';
import { useComfyStore } from '../stores/comfyStore';
import { useFaceDetailerStore } from '../stores/faceDetailerStore';
import FaceDetailerModels from '@/components/template/FaceDetailerModels.vue';
import type { FaceDetailerSettings } from '../types/workflow';

const { copySuccess, copyImageToClipboard } = useImageClipboard();

const batch = useImageBatch();
const {
  fileInput,
  items,
  selectedItemId,
  activeItem,
  readyItems,
  processingItems,
  completedItems,
  overallProgress,
  addFiles,
  handleFileInput,
  removeItem,
  clearItems
} = batch;
const isDragging = useImageDropZone(
  useTemplateRef<HTMLElement>('viewport'),
  addFiles
);
const comfyStore = useComfyStore();
const detailerStore = useFaceDetailerStore();

const viewMode = ref<ImageComparisonMode>('split');
const isLightboxOpen = ref(false);

const { isSubmitting, queueBatch, retryItem } = useBatchRunner(batch, {
  target: 'face-detailer',
  uploadPrefix: 'koharu-face-detailer',
  outputNode: '20',
  createBuilder: () => {
    const state = JSON.parse(
      JSON.stringify(detailerStore.state)
    ) as typeof detailerStore.state;
    const seed = resolveSeed(state.seed);
    const settings: FaceDetailerSettings = {
      ...state.settings,
      positivePrompt: resolveDynamicPromptWithSeed(
        state.settings.positivePrompt ?? '',
        seed,
        'fd-positive'
      ),
      negativePrompt: resolveDynamicPromptWithSeed(
        state.settings.negativePrompt ?? '',
        seed,
        'fd-negative'
      )
    };
    return (imageName) =>
      buildFaceDetailerPrompt(
        imageName,
        settings,
        state.models,
        state.loras,
        seed
      );
  }
});

function downloadResult() {
  void saveImage(
    activeItem.value?.resultUrl,
    activeItem.value?.savedFilename || 'face_detailed.png'
  );
}

const canRun = computed(
  () =>
    detailerStore.loaded &&
    comfyStore.isConnected &&
    comfyStore.isFaceDetailerAvailable &&
    Boolean(detailerStore.state.settings.bboxModel) &&
    Boolean(
      detailerStore.state.models.unetName &&
      detailerStore.state.models.clipName &&
      detailerStore.state.models.vaeName
    ) &&
    readyItems.value.length > 0 &&
    !isSubmitting.value
);
</script>

<template>
  <div
    class="bg-background flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden select-none"
  >
    <!-- Top Studio Toolbar -->
    <StudioToolbar
      :total="items.length"
      :completed="completedItems.length"
      :processing="processingItems.length"
      :is-submitting="isSubmitting"
      run-label="Detail Faces"
      :run-icon="WandSparkles"
      :can-run="canRun"
      :ready-count="readyItems.length"
      @clear="clearItems"
      @run="queueBatch"
      ><template #identity>
        <div
          class="border-primary/30 bg-primary/10 text-primary inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-semibold shadow-xs"
        >
          <ScanFace class="h-3.5 w-3.5" />
          <span>Face Detailer Studio</span>
        </div>

        <StatusDot
          v-if="!comfyStore.isConnected || !comfyStore.isFaceDetailerAvailable"
          tone="amber"
          :label="
            !comfyStore.isConnected ? 'ComfyUI Offline' : 'Impact Unavailable'
          "
        /> </template
    ></StudioToolbar>

    <!-- Main Workspace with Resizable Splitter Panels -->
    <StudioLayout
      :sidebar-size="38"
      :sidebar-min-size="28"
      :sidebar-max-size="52"
      :preview-min-size="45"
    >
      <template #sidebar>
        <div
          class="flex h-full min-h-0 flex-col gap-3 overflow-y-auto pr-1.5 pb-4"
        >
          <!-- 1. Parameters Section -->
          <section
            class="border-border bg-card flex shrink-0 flex-col gap-3.5 rounded-xl border p-4 shadow-2xs"
          >
            <FaceDetailerModels />
            <FaceDetailerSection
              :show-enabled="false"
              :settings="detailerStore.state.settings"
            />

            <StudioBatchProgress
              v-if="processingItems.length > 0"
              :progress="overallProgress"
              label="Detailing batch..."
              class="pt-1"
            />
          </section>

          <!-- 2. Image Queue Section -->
          <ImageBatchQueue
            :items="items"
            :selected-id="selectedItemId"
            @select="selectedItemId = $event"
            @select-files="fileInput?.click()"
            @retry="retryItem"
            @remove="removeItem"
            @files="addFiles"
          />
          <input
            ref="fileInput"
            type="file"
            accept="image/*"
            multiple
            class="sr-only"
            @change="handleFileInput"
          />
        </div>
      </template>
      <div
        class="border-border bg-card/80 flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-xl border backdrop-blur-xs"
      >
        <StudioViewportToolbar
          v-model:view-mode="viewMode"
          :item="activeItem"
          :copied="copySuccess"
          copy-label="Copy Detailed Image to Clipboard"
          download-label="Download Detailed PNG"
          @copy="copyImageToClipboard"
          @download="downloadResult"
          @fullscreen="isLightboxOpen = true"
        />

        <!-- Viewport Stage Area -->
        <div
          ref="viewport"
          class="relative flex h-full min-h-0 w-full flex-1 items-center justify-center overflow-hidden p-3"
          :class="!activeItem ? 'bg-card/20' : 'bg-muted/40'"
        >
          <ImageDropOverlay v-if="isDragging && activeItem" />

          <ImageDropzone
            v-if="!activeItem"
            :dragging="isDragging"
            @select="fileInput?.click()"
          >
            <template #icon>
              <ScanFace class="text-primary h-8 w-8" />
            </template>
          </ImageDropzone>

          <!-- Active Item Display Stage -->
          <template v-else>
            <ImageComparison
              :preview-url="activeItem.previewUrl"
              :result-url="activeItem.resultUrl"
              :alt="activeItem.file.name"
              :mode="viewMode"
              result-label="Detailed Result"
            >
              <StudioItemStatus
                :item="activeItem"
                processing-label="Refining face details..."
                :detail="`Detector: ${detailerStore.state.settings.bboxModel || 'Standard BBox'}`"
                error-fallback="Face detailing failed."
                @retry="retryItem(activeItem)"
              />
            </ImageComparison>
          </template>
        </div>

        <ImageMetadataBar
          v-if="activeItem"
          :width="activeItem.width"
          :height="activeItem.height"
          :file-size="activeItem.file.size"
          :duration-ms="activeItem.durationMs"
          :status="activeItem.status"
        />
      </div>
    </StudioLayout>

    <StudioFooter
      v-model:lightbox-open="isLightboxOpen"
      :item="activeItem"
      :copied="copySuccess"
      offline-task="run face detailer jobs"
      @copy="copyImageToClipboard"
      @download="downloadResult"
    />
  </div>
</template>
