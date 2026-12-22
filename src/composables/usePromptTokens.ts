import { ComfyApi } from '@/services/comfyApi';
import { Wildcards } from '@/services/wildcards';
import { encodedPrompts } from '@/services/workflowBuilder';
import { useComfyStore } from '@/stores/comfyStore';
import { useLauncherStore } from '@/stores/launcherStore';
import { useWorkflowStore } from '@/stores/workflowStore';
import {
  hasDynamicPrompt,
  hasWildcards,
  resolveDynamicPromptWithSeed,
  type WildcardMap
} from '@/utils/dynamicPrompt';
import { estimateTokens } from '@/utils/promptTools';
import { watchDebounced } from '@vueuse/core';
import { computed, shallowRef } from 'vue';

function label(text: string, count: number | undefined, isExact: boolean) {
  const total = count ?? estimateTokens(text);
  const prefix = isExact && count !== undefined ? '' : '~';
  return `${total ? prefix : ''}${total} ${total === 1 ? 'token' : 'tokens'}`;
}

export function usePromptTokens() {
  const comfyStore = useComfyStore();
  const launcherStore = useLauncherStore();
  const workflowStore = useWorkflowStore();
  const wildcards = shallowRef<WildcardMap>({});
  const counts = shallowRef<number[] | null>(null);
  let latestRequest = 0;

  void Wildcards.load()
    .then((loaded) => (wildcards.value = loaded ?? {}))
    .catch(() => {});

  const texts = computed(() => {
    const { profile, moss, imageInput, resolution, sampler } = workflowStore;
    const resolve = (text: string, salt: string) =>
      resolveDynamicPromptWithSeed(text, sampler.seed, salt, wildcards.value);
    const state = {
      profile,
      moss,
      imageInput,
      resolution,
      positivePrompt: resolve(workflowStore.positivePrompt, 'positive'),
      negativePrompt: resolve(workflowStore.negativePrompt, 'negative')
    };
    try {
      return { ...encodedPrompts(state), isValid: true };
    } catch {
      return {
        positive: state.positivePrompt,
        negative: state.negativePrompt,
        isValid: false
      };
    }
  });

  async function countTokens() {
    const request = ++latestRequest;
    const { positive, negative } = texts.value;
    const result = comfyStore.isConnected
      ? await ComfyApi.countPromptTokens(
          launcherStore.config.serverUrl,
          workflowStore.profile,
          [positive, negative]
        )
      : null;
    if (request === latestRequest) counts.value = result;
  }

  watchDebounced(
    [
      () => texts.value.positive,
      () => texts.value.negative,
      () => workflowStore.profile,
      () => comfyStore.isConnected
    ],
    countTokens,
    { debounce: 300, immediate: true }
  );

  const variesPerRoll = (template: string) =>
    (workflowStore.sampler.randomizeSeed || workflowStore.sampler.seed < 0) &&
    (hasDynamicPrompt(template) || hasWildcards(template));

  const positiveTokens = computed(() =>
    label(
      texts.value.positive,
      counts.value?.[0],
      texts.value.isValid && !variesPerRoll(workflowStore.positivePrompt)
    )
  );
  const negativeTokens = computed(() =>
    label(
      texts.value.negative,
      counts.value?.[1],
      !variesPerRoll(workflowStore.negativePrompt)
    )
  );

  return { positiveTokens, negativeTokens };
}
