<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core';
import {
  CloudDownload,
  FolderOpen,
  FolderSearch,
  Images,
  Loader2,
  Square,
  X
} from '@lucide/vue';
import { useIntervalFn } from '@vueuse/core';
import { computed, onMounted, ref } from 'vue';
import { toast } from 'vue-sonner';
import NoticeBanner from '@/components/layout/NoticeBanner.vue';
import SettingsSection from '@/components/layout/SettingsSection.vue';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { useConfirmDialog } from '@/composables/useConfirmDialog';
import {
  cancelMossDatasetDownload,
  downloadMossDataset,
  getMossDatasetStatus,
  setMossDatasetDir,
  type MossDatasetStatus
} from '@/services/mossCatalog';

const count = new Intl.NumberFormat('en');
const { confirm } = useConfirmDialog();
const status = ref<MossDatasetStatus>();

const download = computed(() => status.value?.download);
const running = computed(() => download.value?.running === true);
const percent = computed(() =>
  download.value?.total
    ? Math.floor((download.value.done / download.value.total) * 100)
    : 0
);

const poller = useIntervalFn(refreshStatus, 1000, { immediate: false });

async function refreshStatus() {
  try {
    status.value = await getMossDatasetStatus();
  } catch (error) {
    toast.error('Could not read the MOSS dataset status', {
      description: String(error)
    });
  }
  if (running.value) poller.resume();
  else poller.pause();
}

async function changeDir(dir: string | null) {
  try {
    await setMossDatasetDir(dir);
  } catch (error) {
    toast.error('Could not set the dataset folder', {
      description: String(error)
    });
  }
  await refreshStatus();
}

async function browseDir() {
  const selected = await invoke<string | null>('pick_directory', {
    title: 'Select a folder for the MOSS Catalog dataset',
    defaultPath: status.value?.dir ?? undefined
  }).catch(() => null);
  if (selected) await changeDir(selected);
}

function showInFolder(path: string) {
  invoke('show_in_folder', { path }).catch((error) =>
    toast.error('Could not open the folder', { description: String(error) })
  );
}

async function startDownload() {
  const confirmed = await confirm({
    title: 'Download the MOSS Catalog dataset?',
    description: `Downloads about 2 GB (around 70,000 images and thumbnails) into ${status.value?.dir}. Files already in the folder are skipped, so you can stop and resume.`,
    confirmLabel: 'Download'
  });
  if (!confirmed) return;
  try {
    await downloadMossDataset();
  } catch (error) {
    toast.error('Could not start the download', {
      description: String(error)
    });
  }
  await refreshStatus();
}

async function stopDownload() {
  await cancelMossDatasetDownload().catch(console.error);
  await refreshStatus();
}

onMounted(refreshStatus);
</script>

<template>
  <SettingsSection
    title="MOSS Catalog dataset"
    description="Catalog images load from Hugging Face. Download the full dataset to browse them from disk."
    icon-class="text-violet-400"
  >
    <template #icon>
      <Images class="h-3.5 w-3.5" />
    </template>

    <Field class="gap-1.5">
      <FieldLabel class="text-foreground text-xs font-medium">
        Dataset folder
      </FieldLabel>
      <div class="flex items-center gap-2">
        <div class="relative flex-1">
          <FolderOpen
            class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2"
          />
          <Input
            :model-value="status?.dir ?? ''"
            readonly
            placeholder="Not set, images load from Hugging Face"
            class="text-foreground pl-9 font-mono text-xs"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="iconSm"
          :disabled="!status?.dir"
          title="Open in Explorer"
          class="border-border bg-secondary text-muted-foreground hover:text-foreground h-8 w-8 shrink-0"
          @click="status?.dir && showInFolder(status.dir)"
        >
          <FolderOpen class="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="iconSm"
          :disabled="!status?.dir || running"
          title="Stop using the local folder"
          class="border-border bg-secondary text-muted-foreground hover:text-foreground h-8 w-8 shrink-0"
          @click="changeDir(null)"
        >
          <X class="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          :disabled="running"
          class="border-border bg-secondary text-foreground hover:bg-accent shrink-0 text-xs font-medium"
          @click="browseDir"
        >
          <FolderSearch class="h-3.5 w-3.5" />
          Browse
        </Button>
      </div>
      <FieldDescription class="text-xs">
        Needs about 2 GB free. Images missing from the folder still load from
        Hugging Face.
      </FieldDescription>
    </Field>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-muted-foreground min-w-0 flex-1 text-xs">
        Downloads every image and thumbnail. Run it again after a catalog update
        to fetch only the new files.
      </p>
      <Button
        v-if="running"
        type="button"
        variant="outline"
        size="sm"
        class="border-border bg-secondary hover:bg-accent h-8 shrink-0 gap-1.5 text-xs font-medium"
        @click="stopDownload"
      >
        <Square class="h-3.5 w-3.5 text-rose-400" />
        Stop
      </Button>
      <Button
        v-else
        type="button"
        size="sm"
        :disabled="!status?.dir"
        class="h-8 shrink-0 gap-1.5 text-xs font-medium"
        @click="startDownload"
      >
        <CloudDownload class="h-3.5 w-3.5" />
        Download dataset
      </Button>
    </div>

    <div
      v-if="download && (running || download.total)"
      class="border-border/60 bg-muted/20 flex flex-col gap-2 rounded-lg border p-3"
      role="status"
      aria-live="polite"
    >
      <div class="flex items-baseline justify-between gap-3 text-xs">
        <p class="text-foreground flex items-center gap-1.5 font-medium">
          <Loader2 v-if="running" class="h-3.5 w-3.5 animate-spin" />
          {{
            running
              ? download.total
                ? 'Downloading…'
                : 'Checking files…'
              : 'Last download'
          }}
        </p>
        <span class="text-muted-foreground font-mono">{{ percent }}%</span>
      </div>
      <Progress :model-value="percent" class="h-1.5" />
      <p class="text-muted-foreground font-mono text-xs">
        {{ count.format(download.done) }} of
        {{ count.format(download.total) }} files<template
          v-if="download.failed"
        >
          · {{ count.format(download.failed) }} failed</template
        >
      </p>
    </div>

    <NoticeBanner v-if="download?.error && !running" tone="destructive">
      {{
        download.failed
          ? `Some files failed. Download again to retry them. Last error: ${download.error}`
          : download.error
      }}
    </NoticeBanner>
  </SettingsSection>
</template>
