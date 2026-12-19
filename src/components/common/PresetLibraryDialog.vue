<script setup lang="ts">
import { computed, onMounted, ref, watch, type Component } from 'vue';
import { useRouter } from 'vue-router';
import {
  ArrowUpRight,
  Check,
  FolderOpen,
  Library,
  Plus,
  PlusCircle,
  RefreshCw,
  Search,
  Trash2,
  X
} from '@lucide/vue';
import GeneratedThumbnailOption from '@/components/library/GeneratedThumbnailOption.vue';
import LibraryEntryCard from '@/components/library/LibraryEntryCard.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useConfirmDialog } from '@/composables/useConfirmDialog';
import { useGeneratedImageThumbnail } from '@/composables/useGeneratedImageThumbnail';
import { LibraryService } from '@/services/libraryService';
import { useLibraryStore } from '@/stores/libraryStore';
import type { LibraryListEntry } from '@/types/library';
import { matchesQuery } from '@/utils/librarySearch';

const props = defineProps<{
  category: 'loras' | 'prompts';
  noun: string;
  title: string;
  description: string;
  icon: Component;
  loadIcon: Component;
  loadLabel: string;
  saveLabel: string;
  searchPlaceholder: string;
  emptyTitle: string;
  emptyText: string;
  namePlaceholder: string;
  descriptionPlaceholder: string;
  folderLabel: string;
  canSave: boolean;
  defaultName: () => string;
  buildPreset: () => { data: unknown; detail?: string };
}>();
const emit = defineEmits<{ opened: [] }>();
const open = defineModel<boolean>('open', { required: true });

const router = useRouter();
const libraryStore = useLibraryStore();
const { confirm } = useConfirmDialog();
const {
  imageUrl: generatedImageUrl,
  useImage: useGeneratedImage,
  saveThumbnail
} = useGeneratedImageThumbnail(`${props.category.slice(0, -1)}-preset`);

const activeTab = ref<'load' | 'save'>('load');
const entries = computed(() => libraryStore.getEntries(props.category));
const isLoading = computed(() => libraryStore.isLoading(props.category));
const searchQuery = ref('');
const saveName = ref('');
const saveDescription = ref('');
const saveSuccessMessage = ref('');
const filteredEntries = computed(() =>
  entries.value.filter((entry) => matchesQuery(entry, searchQuery.value))
);

const fetchEntries = () => libraryStore.fetchCategory(props.category);

watch(open, (isOpen) => {
  if (!isOpen) return;
  void fetchEntries();
  saveSuccessMessage.value = '';
  emit('opened');
  if (!saveName.value) saveName.value = props.defaultName();
});

onMounted(() => {
  if (open.value) void fetchEntries();
});

function openLibrary() {
  open.value = false;
  void router.push(`/library?tab=${props.category}`);
}

async function savePreset() {
  const name = saveName.value.trim();
  if (!name) return;
  const { data, detail } = props.buildPreset();
  await libraryStore.saveItem({
    category: props.category,
    name,
    description: saveDescription.value.trim() || undefined,
    thumbnailId: await saveThumbnail(),
    data
  });
  saveSuccessMessage.value = `Saved "${name}"${detail ? ` (${detail})` : ''} to Library!`;
  saveName.value = '';
  saveDescription.value = '';
  useGeneratedImage.value = false;
  setTimeout(() => {
    activeTab.value = 'load';
    saveSuccessMessage.value = '';
  }, 900);
}

async function requestDelete(entry: LibraryListEntry) {
  const title = props.noun.charAt(0).toUpperCase() + props.noun.slice(1);
  const confirmed = await confirm({
    title: `Delete ${title} Preset?`,
    description: `Are you sure you want to delete "${entry.name}"? This will permanently remove this preset from your ${props.noun} library.`
  });
  if (!confirmed) return;

  try {
    await libraryStore.deleteItem(entry.id, props.category);
  } catch (err) {
    console.error(`Failed to delete ${props.noun} preset:`, err);
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent
      class="border-border bg-card flex max-h-[88vh] w-full max-w-5xl min-w-[70vw] flex-col gap-0 overflow-hidden p-0 shadow-2xl"
    >
      <DialogHeader
        class="border-border bg-background/50 flex flex-row items-center justify-between border-b px-5 py-3.5"
      >
        <div class="flex items-center gap-2.5">
          <div
            class="bg-primary/10 text-primary border-primary/20 flex h-8 w-8 items-center justify-center rounded-lg border"
          >
            <component :is="icon" class="h-4 w-4" />
          </div>
          <div>
            <DialogTitle
              class="text-foreground text-sm font-bold tracking-tight"
            >
              {{ title }}
            </DialogTitle>
            <DialogDescription class="text-muted-foreground text-xs">
              {{ description }}
            </DialogDescription>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            title="Open full Library"
            class="border-border bg-secondary hover:bg-accent h-7.5 gap-1 px-2.5 text-xs"
            @click="openLibrary"
          >
            <Library class="h-3.5 w-3.5" />
            <span>Open Library</span>
            <ArrowUpRight class="h-3 w-3" />
          </Button>

          <Button
            size="sm"
            variant="outline"
            title="Open library folder"
            class="border-border bg-secondary hover:bg-accent h-7.5 gap-1 px-2.5 text-xs"
            @click="LibraryService.openFolder(category)"
          >
            <FolderOpen class="h-3.5 w-3.5" />
            <span>Open Folder</span>
          </Button>

          <Button
            size="iconSm"
            variant="outline"
            :disabled="isLoading"
            title="Refresh presets from disk"
            class="border-border bg-secondary hover:bg-accent h-7.5 w-7.5"
            @click="fetchEntries"
          >
            <RefreshCw
              class="h-3.5 w-3.5"
              :class="{ 'animate-spin': isLoading }"
            />
          </Button>
          <DialogCloseButton class="h-7.5 w-7.5" />
        </div>
      </DialogHeader>

      <Tabs v-model="activeTab" class="flex flex-1 flex-col overflow-hidden">
        <div class="border-border bg-muted/20 border-b px-6 py-3">
          <TabsList class="bg-muted/80 h-10 gap-1 rounded-lg p-1">
            <TabsTrigger
              value="load"
              class="data-[state=active]:bg-background data-[state=active]:text-foreground flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition-all data-[state=active]:shadow-xs"
            >
              <component :is="loadIcon" class="h-3.5 w-3.5" />
              {{ loadLabel }} ({{ entries.length }})
            </TabsTrigger>
            <TabsTrigger
              value="save"
              class="data-[state=active]:bg-background data-[state=active]:text-foreground flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition-all data-[state=active]:shadow-xs"
            >
              <PlusCircle class="h-3.5 w-3.5" />
              {{ saveLabel }}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          value="load"
          class="m-0 flex flex-1 flex-col overflow-hidden outline-hidden"
        >
          <div
            class="border-border bg-card/20 flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3"
          >
            <div class="relative min-w-65 flex-1">
              <Search
                class="text-muted-foreground absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2"
              />
              <Input
                v-model="searchQuery"
                :placeholder="searchPlaceholder"
                class="bg-background/80 focus:ring-primary/30 h-8 w-full pr-8 pl-8.5 text-xs"
              />
              <button
                v-if="searchQuery"
                type="button"
                class="text-muted-foreground hover:text-foreground absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer"
                @click="searchQuery = ''"
              >
                <X class="h-3.5 w-3.5" />
              </button>
            </div>

            <slot name="toolbar" :count="filteredEntries.length" />
          </div>

          <ScrollArea class="h-[52vh] px-5 py-4">
            <div
              v-if="filteredEntries.length === 0"
              class="flex h-56 flex-col items-center justify-center gap-2 text-center"
            >
              <div
                class="bg-muted text-muted-foreground flex h-12 w-12 items-center justify-center rounded-full"
              >
                <component :is="loadIcon" class="h-6 w-6 opacity-40" />
              </div>
              <span class="text-foreground text-xs font-semibold">{{
                emptyTitle
              }}</span>
              <p class="text-muted-foreground max-w-sm text-xs">
                {{
                  searchQuery ? `No presets match "${searchQuery}".` : emptyText
                }}
              </p>
            </div>

            <div v-else class="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              <LibraryEntryCard
                v-for="entry in filteredEntries"
                :key="entry.id"
                :entry="entry"
              >
                <template #manage>
                  <slot name="manage" :entry="entry" />
                  <Button
                    size="iconSm"
                    variant="ghost"
                    class="text-muted-foreground hover:text-destructive h-7 w-7"
                    title="Delete Preset"
                    @click="requestDelete(entry)"
                  >
                    <Trash2 class="h-3.5 w-3.5" />
                  </Button>
                </template>

                <template #apply>
                  <slot name="apply" :entry="entry" />
                </template>
              </LibraryEntryCard>
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent
          value="save"
          class="m-0 flex flex-1 flex-col overflow-hidden outline-hidden"
        >
          <ScrollArea class="h-[56vh] px-6 py-5.5">
            <div class="flex w-full flex-col gap-5">
              <div
                v-if="saveSuccessMessage"
                class="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-400"
              >
                <Check class="h-4 w-4" />
                <span>{{ saveSuccessMessage }}</span>
              </div>

              <div class="flex flex-col gap-1.5">
                <Label class="text-foreground text-xs font-bold"
                  >Preset Name</Label
                >
                <Input
                  v-model="saveName"
                  :placeholder="namePlaceholder"
                  class="text-xs"
                />
              </div>

              <div class="flex flex-col gap-1.5">
                <Label class="text-foreground text-xs font-bold"
                  >Description (Optional)</Label
                >
                <Input
                  v-model="saveDescription"
                  :placeholder="descriptionPlaceholder"
                  class="text-xs"
                />
              </div>

              <GeneratedThumbnailOption
                v-if="generatedImageUrl"
                v-model="useGeneratedImage"
                :src="generatedImageUrl"
              />

              <slot name="save-fields" />
            </div>
          </ScrollArea>

          <div
            class="border-border bg-muted/30 flex items-center justify-between border-t px-6 py-3"
          >
            <span class="text-muted-foreground text-xs">
              Saved to your
              <code class="text-foreground font-mono font-semibold"
                >Library / {{ folderLabel }}</code
              >.
            </span>

            <Button
              class="bg-primary text-primary-foreground hover:bg-primary/90 gap-1.5 px-4 text-xs font-semibold"
              :disabled="!saveName.trim() || !canSave"
              @click="savePreset"
            >
              <Plus class="h-3.5 w-3.5" />
              <span>Save to Library</span>
            </Button>
          </div>
        </TabsContent>
      </Tabs>
    </DialogContent>
  </Dialog>
</template>
