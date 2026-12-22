/** @vitest-environment happy-dom */
import { ComfyApi } from '@/services/comfyApi';
import { Wildcards } from '@/services/wildcards';
import { useComfyStore } from '@/stores/comfyStore';
import { useWorkflowStore } from '@/stores/workflowStore';
import { deferred } from '@/test/deferred';
import { createPinia, setActivePinia } from 'pinia';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi
} from 'vitest';
import { effectScope } from 'vue';
import { usePromptTokens } from './usePromptTokens';

function setup(connected = true) {
  const comfyStore = useComfyStore();
  const workflowStore = useWorkflowStore();
  comfyStore.isConnected = connected;
  workflowStore.positivePrompt = '1girl,  red coat,';
  workflowStore.negativePrompt = 'blurry';
  const scope = effectScope();
  onTestFinished(() => scope.stop());
  const tokens = scope.run(() => usePromptTokens());
  if (!tokens) throw new Error('usePromptTokens did not run');
  return { workflowStore, comfyStore, tokens };
}

const settle = () => vi.advanceTimersByTimeAsync(300);

beforeEach(() => {
  vi.useFakeTimers();
  setActivePinia(createPinia());
  vi.spyOn(Wildcards, 'load').mockResolvedValue({});
});
afterEach(() => vi.useRealTimers());

describe('usePromptTokens', () => {
  it('counts the text a generation encodes', async () => {
    const count = vi
      .spyOn(ComfyApi, 'countPromptTokens')
      .mockResolvedValue([5, 1]);
    const { tokens } = setup();

    await settle();

    expect(count).toHaveBeenCalledWith(expect.any(String), 'anima', [
      '1girl, red coat',
      'blurry'
    ]);
    expect(tokens.positiveTokens.value).toBe('5 tokens');
    expect(tokens.negativeTokens.value).toBe('1 token');
  });

  it('shows an estimate while ComfyUI is offline', async () => {
    const count = vi.spyOn(ComfyApi, 'countPromptTokens');
    const { tokens } = setup(false);

    await settle();

    expect(count).not.toHaveBeenCalled();
    expect(tokens.positiveTokens.value).toMatch(/^~\d+ tokens$/u);
  });

  it('shows an estimate when the server cannot count', async () => {
    vi.spyOn(ComfyApi, 'countPromptTokens').mockResolvedValue(null);
    const { tokens } = setup();

    await settle();

    expect(tokens.positiveTokens.value).toMatch(/^~/u);
  });

  it('marks the count as approximate when a random seed picks the text', async () => {
    vi.spyOn(ComfyApi, 'countPromptTokens').mockResolvedValue([4, 1]);
    const { tokens, workflowStore } = setup();
    workflowStore.sampler.randomizeSeed = true;
    workflowStore.positivePrompt = '{red|dark blue} coat';

    await settle();
    expect(tokens.positiveTokens.value).toBe('~4 tokens');
    expect(tokens.negativeTokens.value).toBe('1 token');

    workflowStore.sampler.randomizeSeed = false;
    workflowStore.sampler.seed = 7;
    await settle();
    expect(tokens.positiveTokens.value).toBe('4 tokens');
  });

  it('ignores a late answer for an older prompt', async () => {
    const slow = deferred<number[] | null>();
    vi.spyOn(ComfyApi, 'countPromptTokens')
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue([9, 1]);
    const { tokens, workflowStore } = setup();
    await settle();

    workflowStore.positivePrompt = 'a longer prompt';
    await settle();
    slow.resolve([5, 1]);
    await settle();

    expect(tokens.positiveTokens.value).toBe('9 tokens');
  });
});
