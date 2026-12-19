import { useComfyStore } from '@/stores/comfyStore';
import { sliderBinding } from '@/utils/sliderBinding';
import { computed, type Ref } from 'vue';

const FALLBACK_SAMPLERS = [
  'er_sde',
  'euler',
  'euler_ancestral',
  'dpmpp_2m',
  'dpmpp_sde'
];
const FALLBACK_SCHEDULERS = [
  'simple',
  'normal',
  'karras',
  'exponential',
  'sgm_uniform'
];

interface DetailPassSettings {
  steps: number;
  cfg: number;
  turboEnabled: boolean;
  turboSteps: number;
  turboLora: string;
}

export function useDetailPassControls(settings: Ref<DetailPassSettings>) {
  const comfyStore = useComfyStore();

  const samplerOptions = computed(() =>
    comfyStore.availableSamplers.length > 0
      ? comfyStore.availableSamplers
      : FALLBACK_SAMPLERS
  );
  const schedulerOptions = computed(() =>
    comfyStore.availableSchedulers.length > 0
      ? comfyStore.availableSchedulers
      : FALLBACK_SCHEDULERS
  );
  const turboLoraOptions = computed(() =>
    Array.from(
      new Set(
        [settings.value.turboLora, ...comfyStore.availableLoras].filter(Boolean)
      )
    )
  );

  const controlledSteps = computed({
    get: () =>
      settings.value.turboEnabled
        ? settings.value.turboSteps
        : settings.value.steps,
    set: (value: number) => {
      if (settings.value.turboEnabled) settings.value.turboSteps = value;
      else settings.value.steps = value;
    }
  });

  const stepsSlider = sliderBinding(
    () => controlledSteps.value,
    (value) => (controlledSteps.value = value),
    0
  );
  const cfgSlider = sliderBinding(
    () => settings.value.cfg,
    (value) => (settings.value.cfg = value),
    1
  );

  return {
    samplerOptions,
    schedulerOptions,
    turboLoraOptions,
    controlledSteps,
    stepsSlider,
    cfgSlider
  };
}
