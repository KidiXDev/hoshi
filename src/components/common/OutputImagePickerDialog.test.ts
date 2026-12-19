import { refreshOutputImages, type OutputImage } from '@/services/imageGallery';
import { useLauncherStore } from '@/stores/launcherStore';
/**
 * @vitest-environment happy-dom
 */
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OutputImagePickerDialog from './OutputImagePickerDialog.vue';

vi.mock(import('@/services/imageGallery'), async (importOriginal) => ({
  ...(await importOriginal()),
  refreshOutputImages: vi.fn()
}));

vi.mock(import('@/services/appStorage'), () => ({
  loadAppData: vi.fn(async () => null),
  saveAppData: vi.fn(async () => {}),
  deleteAppData: vi.fn(async () => {})
}));

function outputImage(localId: string, modifiedMs: number): OutputImage {
  return {
    localId,
    path: `F:/ComfyUI/output/${localId}.png`,
    filename: `${localId}.png`,
    subfolder: '',
    extension: 'png',
    fileSize: 1,
    modifiedMs,
    prompt: '',
    model: ''
  };
}

const passthrough = { template: '<div><slot /></div>' };

function mountPicker() {
  return mount(OutputImagePickerDialog, {
    props: { open: false },
    global: {
      stubs: {
        Dialog: passthrough,
        DialogContent: passthrough,
        DialogHeader: passthrough,
        DialogTitle: passthrough,
        DialogCloseButton: true
      }
    }
  });
}

function browseButton(wrapper: ReturnType<typeof mountPicker>) {
  const button = wrapper
    .findAll('button')
    .find((candidate) => candidate.text().trim() === 'Browse Files');
  if (!button) throw new Error('Missing Browse Files button');
  return button;
}

enableAutoUnmount(afterEach);

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('OutputImagePickerDialog', () => {
  it('loads the output images of the configured ComfyUI folder when opened', async () => {
    const launcher = useLauncherStore();
    launcher.config.workingDir = 'F:/ComfyUI';
    launcher.config.args = '--port 8188';
    vi.mocked(refreshOutputImages).mockResolvedValue([
      outputImage('a', 1),
      outputImage('b', 2)
    ]);
    const wrapper = mountPicker();

    await wrapper.setProps({ open: true });
    await flushPromises();

    expect(refreshOutputImages).toHaveBeenCalledWith('F:/ComfyUI', [
      '--port',
      '8188'
    ]);
    expect(wrapper.text()).toContain('2');
    expect(wrapper.text()).not.toContain('No output images');
  });

  it('shows an empty state without a ComfyUI folder', async () => {
    const wrapper = mountPicker();

    await wrapper.setProps({ open: true });
    await flushPromises();

    expect(refreshOutputImages).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('No output images');
  });

  it('closes and asks for the file picker on Browse Files', async () => {
    const wrapper = mountPicker();
    await wrapper.setProps({ open: true });
    await flushPromises();

    await browseButton(wrapper).trigger('click');

    expect(wrapper.emitted('browse')).toHaveLength(1);
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });
});
