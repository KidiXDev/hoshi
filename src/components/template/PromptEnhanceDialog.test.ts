/**
 * @vitest-environment happy-dom
 */
import { useAiStore } from '@/stores/aiStore';
import { useWorkflowStore } from '@/stores/workflowStore';
import { deferred } from '@/test/deferred';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, defineComponent, h } from 'vue';
import PromptEnhanceDialog from './PromptEnhanceDialog.vue';

interface EnhanceCall {
  system: string;
  prompt: string;
  abortSignal: AbortSignal;
  tools?: Record<string, unknown>;
  prepareStep?: (step: { stepNumber: number }) => { toolChoice?: string };
}

type StreamPart = { type: string } & Record<string, unknown>;

const text = (value: string): StreamPart => ({
  type: 'text-delta',
  text: value
});

const ai = vi.hoisted(() => ({
  streamText: vi.fn<
    (options: EnhanceCall) => {
      fullStream: AsyncIterable<StreamPart>;
      finishReason: Promise<'stop' | 'length'>;
    }
  >()
}));

vi.mock(import('ai'), async (importOriginal) => ({
  ...(await importOriginal()),
  streamText: ai.streamText as unknown as (typeof import('ai'))['streamText']
}));

vi.mock(import('@/services/appStorage'), () => ({
  loadAppData: vi.fn(async () => null),
  saveAppData: vi.fn(async () => {}),
  deleteAppData: vi.fn(async () => {})
}));

vi.mock(import('@/services/aiService'), async (importOriginal) => ({
  ...(await importOriginal()),
  fetchAvailableModels: vi.fn(async () => [])
}));

function lastEnhanceCall(): EnhanceCall {
  const call = ai.streamText.mock.lastCall?.[0];
  if (!call) throw new Error('Enhancer was not called');
  return call;
}

enableAutoUnmount(afterEach);

beforeEach(() => {
  setActivePinia(createPinia());
  ai.streamText.mockImplementation(() => ({
    fullStream: (async function* () {
      yield text('refined');
    })(),
    finishReason: Promise.resolve('stop')
  }));
});

async function editor(target: 'positive' | 'negative' = 'positive') {
  const store = useAiStore();
  await vi.waitUntil(() => store.isLoaded);
  store.activeProfile.apiKey = 'test-only';
  const workflow = useWorkflowStore();
  workflow.positivePrompt = '1girl, portrait';
  workflow.negativePrompt = 'blurry';
  const original = computed(() =>
    target === 'positive' ? workflow.positivePrompt : workflow.negativePrompt
  );
  const passthrough = { template: '<div><slot /></div>' };
  const wrapper = mount(
    defineComponent(
      () => () =>
        h(PromptEnhanceDialog, {
          open: true,
          target,
          originalPrompt: original.value
        })
    ),
    {
      global: {
        stubs: {
          Dialog: passthrough,
          DialogContent: passthrough,
          DialogHeader: passthrough,
          DialogTitle: passthrough,
          DialogDescription: passthrough,
          DialogCloseButton: true,
          ScrollArea: passthrough,
          AiModelSelector: true,
          AiReasoningSelector: true
        }
      }
    }
  );
  const button = (label: string) => {
    const found = wrapper
      .findAll('button')
      .find((candidate) => candidate.text().trim() === label);
    if (!found) throw new Error(`Missing button: ${label}`);
    return found;
  };
  return { store, workflow, wrapper, button };
}

describe('prompt enhancer request flow', () => {
  it('uses the selected target source and current model context', async () => {
    const { workflow, wrapper, button } = await editor('negative');
    workflow.models.unetName = 'moss-image-sft.safetensors';
    workflow.profile = 'moss';
    workflow.resolution.width = 768;
    workflow.resolution.height = 1280;
    workflow.positivePrompt = 'An illustrated poster.';
    workflow.moss.layoutEnabled = true;
    workflow.moss.layoutBoxes = [
      {
        id: 'headline',
        kind: 'text',
        x: 0.1,
        y: 0.05,
        width: 0.8,
        height: 0.12,
        caption: 'Cream serif lettering.',
        text: '夜の庭'
      }
    ];
    await flushPromises();

    await button('Enhance prompt').trigger('click');
    await flushPromises();

    const call = lastEnhanceCall();
    const payload = JSON.parse(call.prompt);
    expect(payload).toMatchObject({
      target: 'negative',
      current_prompt: 'blurry'
    });
    expect(JSON.parse(payload.scene_prompt)).toMatchObject({
      summary: { caption: 'An illustrated poster.' },
      items: [{ label: 'text', text: '夜の庭' }]
    });
    expect(call.system).toContain('Target: MOSS-Image.');
    expect(call.system).toContain(
      '"diffusionModel":"moss-image-sft.safetensors","width":768,"height":1280'
    );
    expect(wrapper.text()).toContain('refined');
  });

  it('prevents applying a truncated response', async () => {
    ai.streamText.mockImplementation(() => ({
      fullStream: (async function* () {
        yield text('unfinished');
      })(),
      finishReason: Promise.resolve('length')
    }));
    const { wrapper, button } = await editor();
    await button('Enhance prompt').trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('Reply cut off');
    expect(button('Replace positive').attributes('disabled')).toBeDefined();
    expect(button('Append').attributes('disabled')).toBeDefined();
  });

  it('prevents applying partial output after a stream failure', async () => {
    ai.streamText.mockImplementationOnce(() => ({
      fullStream: (async function* () {
        yield text('unfinished');
        throw new Error('Connection lost');
      })(),
      finishReason: Promise.resolve('stop')
    }));
    const { wrapper, button } = await editor();
    await button('Enhance prompt').trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('Connection lost');
    expect(button('Replace positive').attributes('disabled')).toBeDefined();
  });

  it('shows the reasoning live and folds it once the prompt starts', async () => {
    const writing = deferred<void>();
    ai.streamText.mockImplementationOnce(() => ({
      fullStream: (async function* () {
        yield { type: 'reasoning-start' };
        yield { type: 'reasoning-delta', text: 'Keep the pose' };
        await writing.promise;
        yield { type: 'reasoning-end' };
        yield text('refined');
      })(),
      finishReason: Promise.resolve('stop')
    }));
    const { wrapper, button } = await editor();
    await button('Enhance prompt').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Keep the pose');

    writing.resolve();
    await flushPromises();
    expect(wrapper.text()).toContain('refined');
    expect(wrapper.text()).not.toContain('Keep the pose');

    const thought = wrapper
      .findAll('button')
      .find((candidate) => candidate.text().startsWith('Thought'));
    await thought?.trigger('click');
    expect(wrapper.text()).toContain('Keep the pose');
  });

  it('discards an old stream after switching model profiles', async () => {
    const oldChunk = deferred<string>();
    ai.streamText.mockImplementationOnce(() => ({
      fullStream: (async function* () {
        yield text(await oldChunk.promise);
      })(),
      finishReason: Promise.resolve('stop')
    }));
    const { workflow, wrapper, button } = await editor();
    await button('Enhance prompt').trigger('click');
    const signal = lastEnhanceCall().abortSignal;
    workflow.profile = 'moss';
    await flushPromises();
    oldChunk.resolve('stale Anima result');
    await flushPromises();

    expect(signal.aborted).toBe(true);
    expect(wrapper.text()).not.toContain('stale Anima result');
    expect(button('Replace positive').attributes('disabled')).toBeDefined();
  });
});

async function editing(instruction: string) {
  const dialog = await editor();
  await dialog.button('Edit').trigger('click');
  await dialog.wrapper.get('#enhancer-edit-instruction').setValue(instruction);
  return dialog;
}

describe('prompt enhancer edit mode', () => {
  it('sends the instruction as the operation with the character lookup tools', async () => {
    const { button } = await editing('change the background to a beach');

    await button('Edit prompt').trigger('click');
    await flushPromises();

    const call = lastEnhanceCall();
    expect(JSON.parse(call.prompt)).toEqual({
      target: 'positive',
      current_prompt: '1girl, portrait',
      operation: 'change the background to a beach'
    });
    expect(call.system).toContain('<edit_mode>');
    expect(Object.keys(call.tools ?? {})).toEqual(
      expect.arrayContaining(['search_character_library', 'search_animadex'])
    );
    expect(call.tools).not.toHaveProperty('inject_positive_prompt');
  });

  it('makes the model write the prompt on its last allowed step', async () => {
    const { store, button } = await editing('make her Hatsune Miku');
    store.config.maxToolSteps = 4;

    await button('Edit prompt').trigger('click');

    const { prepareStep } = lastEnhanceCall();
    expect(prepareStep?.({ stepNumber: 2 })).toEqual({});
    expect(prepareStep?.({ stepNumber: 3 })).toEqual({ toolChoice: 'none' });
  });

  it('marks what the edit changed and can show the plain result', async () => {
    ai.streamText.mockImplementationOnce(() => ({
      fullStream: (async function* () {
        yield text('1girl, close-up');
      })(),
      finishReason: Promise.resolve('stop')
    }));
    const { wrapper, button } = await editing('make it a close-up');

    await button('Edit prompt').trigger('click');
    await flushPromises();
    expect(wrapper.get('del').text()).toBe('portrait');
    expect(wrapper.get('ins').text()).toBe('close-up');

    await button('Text').trigger('click');
    expect(wrapper.find('del').exists()).toBe(false);
    expect(wrapper.text()).toContain('1girl, close-up');
  });

  it('says so when the edit changed nothing', async () => {
    ai.streamText.mockImplementationOnce(() => ({
      fullStream: (async function* () {
        yield text('1girl, portrait');
      })(),
      finishReason: Promise.resolve('stop')
    }));
    const { wrapper, button } = await editing('keep it');

    await button('Edit prompt').trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('No changes');
  });

  it('needs an instruction before it can run', async () => {
    const { button } = await editing('   ');

    expect(button('Edit prompt').attributes('disabled')).toBeDefined();
  });

  it('lists the lookups and keeps only the text written after them', async () => {
    ai.streamText.mockImplementationOnce(() => ({
      fullStream: (async function* () {
        yield { type: 'start-step' };
        yield text('Let me look her up.');
        yield {
          type: 'tool-call',
          toolCallId: 'lookup',
          toolName: 'search_character_data',
          input: { query: 'miku' }
        };
        yield {
          type: 'tool-result',
          toolCallId: 'lookup',
          output: { found: true, matches: [{ name: 'hatsune_miku' }] }
        };
        yield { type: 'start-step' };
        yield text('hatsune miku, portrait');
      })(),
      finishReason: Promise.resolve('stop')
    }));
    const { wrapper, button } = await editing('make her Hatsune Miku');

    await button('Edit prompt').trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('Searched Character Data');
    expect(wrapper.text()).toContain('hatsune miku, portrait');
    expect(wrapper.text()).not.toContain('Let me look her up.');
    expect(button('Replace positive').attributes('disabled')).toBeUndefined();
  });

  it('keeps lookup tools out of the enhance request', async () => {
    const { button } = await editor();

    await button('Enhance prompt').trigger('click');
    await flushPromises();

    const call = lastEnhanceCall();
    expect(call).not.toHaveProperty('tools');
    expect(call.system).not.toContain('<edit_mode>');
  });
});
