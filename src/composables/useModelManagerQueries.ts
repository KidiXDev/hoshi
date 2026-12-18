import { useMutation, useQuery } from '@tanstack/vue-query';
import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import { queryClient } from '../lib/queryClient';
import { loadAppData } from '../services/appStorage';
import {
  checkModelUpdate,
  deleteModel,
  droppedFilePaths,
  findLocalModel,
  importModelFiles,
  listLocalModelsIndex,
  moveModel,
  readModelMetadata,
  rescanModels,
  setModelPreview,
  syncModelWithCivitai,
  type LocalModel,
  type LocalModelsIndex,
  type PreviewSource
} from '../services/modelManager';
import { useComfyStore } from '../stores/comfyStore';
import {
  cleanPath,
  parseLauncherArgs,
  useLauncherStore
} from '../stores/launcherStore';
import { queryKeys } from './queryKeys';

/** Civitai API key stored in Settings (empty when unset). */
export async function loadCivitaiApiKey(): Promise<string> {
  try {
    const settings = await loadAppData<{ apiKey?: string }>('civitai_settings');
    return settings?.apiKey?.trim() ?? '';
  } catch {
    return '';
  }
}

function useLauncherScan() {
  const launcherStore = useLauncherStore();
  const workingDir = computed(() => cleanPath(launcherStore.config.workingDir));
  const args = computed(() => parseLauncherArgs(launcherStore.config.args));
  return { launcherStore, workingDir, args };
}

/** Whole local index (memory → disk → scan on the Rust side). */
export function useLocalModelsIndexQuery(queryOptions?: {
  enabled?: MaybeRefOrGetter<boolean>;
}) {
  const { launcherStore, workingDir, args } = useLauncherScan();
  return useQuery({
    queryKey: computed(() => queryKeys.models.index(workingDir.value)),
    queryFn: () => listLocalModelsIndex(workingDir.value, args.value),
    enabled: computed(
      () =>
        launcherStore.hasComfyDirectory &&
        (queryOptions?.enabled ? toValue(queryOptions.enabled) : true)
    ),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false
  });
}

/** Resolves a ComfyUI-style relative model name to its index record. */
export function useLocalModelByNameQuery(
  category: MaybeRefOrGetter<string>,
  relativeName: MaybeRefOrGetter<string>,
  queryOptions?: { enabled?: MaybeRefOrGetter<boolean> }
) {
  const { launcherStore, workingDir, args } = useLauncherScan();
  return useQuery({
    queryKey: computed(() =>
      queryKeys.models.byName(
        workingDir.value,
        toValue(category),
        toValue(relativeName)
      )
    ),
    queryFn: () =>
      findLocalModel(
        workingDir.value,
        args.value,
        toValue(category),
        toValue(relativeName)
      ),
    enabled: computed(
      () =>
        launcherStore.hasComfyDirectory &&
        toValue(relativeName).trim() !== '' &&
        (queryOptions?.enabled ? toValue(queryOptions.enabled) : true)
    ),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false
  });
}

export function useModelMetadataQuery(
  id: MaybeRefOrGetter<string | null | undefined>,
  queryOptions?: { enabled?: MaybeRefOrGetter<boolean> }
) {
  return useQuery({
    queryKey: computed(() => queryKeys.models.metadata(toValue(id) ?? '')),
    queryFn: () => readModelMetadata(toValue(id) ?? ''),
    enabled: computed(
      () =>
        Boolean(toValue(id)) &&
        (queryOptions?.enabled ? toValue(queryOptions.enabled) : true)
    ),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false
  });
}

/** Replaces one record inside every cached index snapshot. */
function replaceIndexedModel(model: LocalModel, previousId = model.id) {
  queryClient.setQueriesData<LocalModelsIndex>(
    { queryKey: ['models', 'index'] },
    (current) =>
      current && {
        ...current,
        models: current.models.map((item) =>
          item.id === previousId ? model : item
        )
      }
  );
  queryClient.setQueriesData<LocalModel | null>(
    { queryKey: ['models', 'byName'] },
    (current) => (current?.id === previousId ? model : current)
  );
}

function removeIndexedModel(id: string) {
  queryClient.setQueriesData<LocalModelsIndex>(
    { queryKey: ['models', 'index'] },
    (current) =>
      current && {
        ...current,
        models: current.models.filter((item) => item.id !== id)
      }
  );
  queryClient.setQueriesData<LocalModel | null>(
    { queryKey: ['models', 'byName'] },
    (current) => (current?.id === id ? null : current)
  );
  queryClient.removeQueries({ queryKey: queryKeys.models.metadata(id) });
}

export async function rescanLocalModelIndex(
  workingDir: string,
  args: string[]
) {
  const index = await rescanModels(workingDir, args);
  queryClient.setQueryData(queryKeys.models.index(workingDir), index);
  void queryClient.invalidateQueries({ queryKey: ['models', 'byName'] });
  return index;
}

function comparablePath(path: string) {
  return path.replaceAll('\\', '/').toLowerCase();
}

export async function indexDownloadedModels(
  workingDir: string,
  args: string[],
  modelPaths: string[]
) {
  const index = await listLocalModelsIndex(workingDir, args);
  const indexed = new Set(
    index.models.map((model) => comparablePath(model.path))
  );
  if (!modelPaths.every((path) => indexed.has(comparablePath(path))))
    return rescanLocalModelIndex(workingDir, args);
  queryClient.setQueryData(queryKeys.models.index(workingDir), index);
  void queryClient.invalidateQueries({ queryKey: ['models', 'byName'] });
  return index;
}

export function useRescanModelsMutation() {
  const { workingDir, args } = useLauncherScan();
  const comfyStore = useComfyStore();
  return useMutation({
    mutationFn: () => rescanLocalModelIndex(workingDir.value, args.value),
    onSuccess: () => comfyStore.invalidateModelPreviews()
  });
}

export function useSyncModelMutation() {
  const comfyStore = useComfyStore();
  return useMutation({
    mutationFn: async (id: string) =>
      syncModelWithCivitai(id, await loadCivitaiApiKey()),
    onSuccess: (model) => {
      replaceIndexedModel(model);
      comfyStore.invalidateModelPreviews();
    }
  });
}

export function useSetModelPreviewMutation() {
  const comfyStore = useComfyStore();
  return useMutation({
    mutationFn: ({ id, source }: { id: string; source: PreviewSource }) =>
      setModelPreview(id, source),
    onSuccess: (model) => {
      replaceIndexedModel(model);
      comfyStore.invalidateModelPreviews();
    }
  });
}

export function useDeleteModelMutation() {
  const comfyStore = useComfyStore();
  return useMutation({
    mutationFn: (id: string) => deleteModel(id),
    onSuccess: (_deleted, id) => {
      removeIndexedModel(id);
      if (comfyStore.isConnected) void comfyStore.refreshModels();
    }
  });
}

export function useMoveModelMutation() {
  const comfyStore = useComfyStore();
  return useMutation({
    mutationFn: ({ id, category }: { id: string; category: string }) =>
      moveModel(id, category),
    onSuccess: (model, { id }) => {
      replaceIndexedModel(model, id);
      queryClient.removeQueries({ queryKey: queryKeys.models.metadata(id) });
      if (comfyStore.isConnected) void comfyStore.refreshModels();
    }
  });
}

export function useImportModelsMutation() {
  const { workingDir, args } = useLauncherScan();
  const comfyStore = useComfyStore();
  return useMutation({
    mutationFn: async ({
      files,
      category
    }: {
      files: File[];
      category: string;
    }) => {
      const paths = await droppedFilePaths(files);
      const result = await importModelFiles(paths, category);
      if (result.imported.length > 0)
        await rescanLocalModelIndex(workingDir.value, args.value);
      return result;
    },
    onSuccess: ({ imported }) => {
      if (imported.length === 0) return;
      if (comfyStore.isConnected) void comfyStore.refreshModels();
    }
  });
}

/** Refreshes `latestVersionId` for a linked model (cached Civitai lookup). */
export function useCheckModelUpdateMutation() {
  return useMutation({
    mutationFn: async (id: string) =>
      checkModelUpdate(id, await loadCivitaiApiKey()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.models.all });
    }
  });
}
