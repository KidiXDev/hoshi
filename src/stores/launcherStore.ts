import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef, triggerRef } from 'vue';
import { toast } from 'vue-sonner';
import { loadAppData, saveAppData } from '../services/appStorage';
import { ComfyApi } from '../services/comfyApi';
import { openComfyOutputFolder } from '../services/imageGallery';
import type {
  ComfyUpdateStatus,
  LauncherConfig,
  LogEntry,
  LogStream,
  ProcessStatus
} from '../types/launcher';
import { getLogLevel, parseAnsiToSpans } from '../utils/logFormatter';

export const DEFAULT_LAUNCHER_CONFIG: LauncherConfig = {
  workingDir: '',
  pythonPath: '',
  args: '--windows-standalone-build --fast fp16_accumulation --cuda-malloc --use-sage-attention --preview-method latent2rgb --enable-manager --disable-auto-launch --enable-cors-header',
  serverUrl: 'http://127.0.0.1:8188',
  autoStart: false,
  closeToTray: false,
  autocompleteEnabled: true,
  autocompleteAlgorithm: 'fuzzy',
  autocompleteLimit: 20,
  autocompleteReplaceUnderscores: false,
  autocompleteIncludeArtistPrefix: true,
  autocompleteEscapeParentheses: true,
  wordAutocompleteEnabled: true,
  promptAutocompleteSource: { anima: 'tag', moss: 'word' },
  promptEditorMode: false
};

export function cleanPath(value: string): string {
  return typeof value === 'string'
    ? value
        .trim()
        .replaceAll(/^['"]+|['"]+$/gu, '')
        .trim()
    : '';
}

export function parseLauncherArgs(value: string): string[] {
  if (typeof value !== 'string') return [];
  return Array.from(
    value.matchAll(/[^\s"']+|"([^"]*)"|'([^']*)'/gu),
    (match) => match[1] ?? match[2] ?? match[0]
  );
}

const STORAGE_KEY = 'launcher_config';
const MAX_LOGS = 2000;
const LOG_TRIM_BATCH = 200;

export const useLauncherStore = defineStore('launcher', () => {
  const config = ref<LauncherConfig>({ ...DEFAULT_LAUNCHER_CONFIG });
  const processStatus = ref<ProcessStatus>('stopped');
  const logs = shallowRef<LogEntry[]>([]);
  let logSequence = 0;
  const isTerminalOpen = ref(false);
  const isUpdating = ref(false);
  const errorMessage = ref('');
  const hasComfyDirectory = computed(
    () => cleanPath(config.value.workingDir).length > 0
  );
  const launchArgs = computed(() => parseLauncherArgs(config.value.args));
  const localSetupMessage = computed(() => {
    if (!hasComfyDirectory.value)
      return 'Choose your ComfyUI folder in Settings to use local images, model discovery, and downloads.';
    if (!cleanPath(config.value.pythonPath))
      return 'Choose your Python executable in Settings to enable local model discovery and start ComfyUI.';
    return '';
  });

  let unlistenLog: UnlistenFn | null = null;
  let unlistenStatus: UnlistenFn | null = null;

  async function loadConfig() {
    try {
      const parsed = await loadAppData<Partial<LauncherConfig>>(STORAGE_KEY);
      if (parsed) {
        if (typeof parsed.args === 'string') {
          parsed.args = parsed.args
            .replace(/^-s\s+(?:ComfyUI[\\/])?main\.py\s*/u, '')
            .trim();
          if (!parsed.args.includes('--enable-cors-header')) {
            parsed.args = `${parsed.args} --enable-cors-header`.trim();
          }
        }
        config.value = {
          ...DEFAULT_LAUNCHER_CONFIG,
          ...parsed,
          promptAutocompleteSource: {
            ...DEFAULT_LAUNCHER_CONFIG.promptAutocompleteSource,
            ...parsed.promptAutocompleteSource
          }
        };
      }
    } catch {}
  }

  async function saveConfig(newConfig?: Partial<LauncherConfig>) {
    if (newConfig) {
      config.value = {
        ...config.value,
        ...newConfig,
        ...(newConfig.workingDir !== undefined && {
          workingDir: cleanPath(newConfig.workingDir)
        }),
        ...(newConfig.pythonPath !== undefined && {
          pythonPath: cleanPath(newConfig.pythonPath)
        }),
        ...(newConfig.serverUrl !== undefined && {
          serverUrl: cleanPath(newConfig.serverUrl)
        })
      };
    }
    await saveAppData(STORAGE_KEY, config.value);
  }

  async function selectComfyDir(): Promise<string | null> {
    try {
      const selected = await invoke<string | null>('pick_directory', {
        title: 'Select ComfyUI Folder (the folder containing main.py)',
        defaultPath: config.value.workingDir
      });
      return selected;
    } catch (e) {
      console.error('Failed to open directory dialog', e);
      return null;
    }
  }

  async function selectPythonDir(): Promise<string | null> {
    try {
      const selected = await invoke<string | null>('pick_directory', {
        title: 'Select Embedded Python Directory (e.g. python_embeded)',
        defaultPath: config.value.pythonPath
      });
      return selected;
    } catch (e) {
      console.error('Failed to open directory dialog', e);
      return null;
    }
  }

  async function selectPythonFile(): Promise<string | null> {
    try {
      const selected = await invoke<string | null>('pick_file', {
        title: 'Select Python Executable',
        defaultPath: config.value.pythonPath,
        filterName: 'Executable',
        filterExtensions: ['exe']
      });
      return selected;
    } catch (e) {
      console.error('Failed to open file dialog', e);
      return null;
    }
  }

  function addLog(stream: LogStream, message: string, timestamp?: number) {
    const time = timestamp || Date.now();
    logs.value.push({
      id: ++logSequence,
      stream,
      message,
      timestamp: time,
      time: new Date(time).toLocaleTimeString(),
      level: getLogLevel(stream, message),
      spans: parseAnsiToSpans(message)
    });
    if (logs.value.length > MAX_LOGS + LOG_TRIM_BATCH)
      logs.value.splice(0, logs.value.length - MAX_LOGS);
    triggerRef(logs);
  }

  function clearLogs() {
    logs.value = [];
  }

  async function initTauriListeners() {
    await loadConfig();

    try {
      const isRunning = await invoke<boolean>('get_comfyui_status');
      processStatus.value = isRunning ? 'running' : 'stopped';
    } catch {
      // not running in Tauri or mock
    }

    try {
      if (!unlistenLog) {
        unlistenLog = await listen<{
          stream: LogStream;
          message: string;
          timestamp: number;
        }>('comfyui-log', (event) => {
          addLog(
            event.payload.stream,
            event.payload.message,
            event.payload.timestamp
          );
        });
      }

      if (!unlistenStatus) {
        unlistenStatus = await listen<{
          status: string;
          code: number | null;
        }>('comfyui-status', (event) => {
          if (event.payload.status === 'running') {
            processStatus.value = 'running';
            addLog('system', 'ComfyUI process started.');
          } else if (event.payload.status === 'stopped') {
            processStatus.value = 'stopped';
            addLog(
              'system',
              `ComfyUI process stopped. (Exit code: ${event.payload.code ?? 'N/A'})`
            );
          }
        });
      }
    } catch {
      // Running outside Tauri container
    }

    if (config.value.autoStart && processStatus.value === 'stopped') {
      await startServer();
    }
  }

  async function startServer() {
    if (localSetupMessage.value) {
      errorMessage.value = localSetupMessage.value;
      toast.error('ComfyUI cannot start yet', {
        description: localSetupMessage.value
      });
      return;
    }
    if (
      isUpdating.value ||
      processStatus.value === 'running' ||
      processStatus.value === 'starting' ||
      processStatus.value === 'stopping'
    ) {
      return;
    }

    processStatus.value = 'starting';
    errorMessage.value = '';
    addLog('system', `Starting ComfyUI from ${config.value.workingDir}...`);

    try {
      await invoke('start_comfyui', {
        workingDir: config.value.workingDir,
        pythonPath: config.value.pythonPath,
        args: launchArgs.value
      });
      processStatus.value = 'running';
    } catch (err) {
      processStatus.value = 'error';
      errorMessage.value = String(err);
      addLog('stderr', `Failed to start ComfyUI: ${err}`);
      toast.error('Failed to start ComfyUI', { description: String(err) });
    }
  }

  async function stopServer() {
    if (processStatus.value === 'stopping') return;

    processStatus.value = 'stopping';
    errorMessage.value = '';
    try {
      addLog('system', 'Requesting graceful ComfyUI shutdown...');
      const gracefulRequested = await ComfyApi.shutdown(config.value.serverUrl);
      await invoke('stop_comfyui', { gracefulRequested });
      processStatus.value = 'stopped';
    } catch (err) {
      processStatus.value = 'running';
      addLog('stderr', `Failed to stop ComfyUI: ${err}`);
      throw err;
    }
  }

  async function restartServer() {
    await stopServer();
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        resolve();
      }, 1000);
    });
    await startServer();
  }

  async function injectBridge(): Promise<string | null> {
    try {
      const result = await invoke<string>('inject_bridge_custom_node', {
        workingDir: config.value.workingDir
      });
      return result;
    } catch (err) {
      console.error('Failed to inject bridge custom node', err);
      return null;
    }
  }

  function checkComfyUpdate() {
    return invoke<ComfyUpdateStatus>('check_comfyui_update', {
      workingDir: config.value.workingDir,
      pythonPath: config.value.pythonPath
    });
  }

  async function updateComfy() {
    if (isUpdating.value) return;
    isUpdating.value = true;
    try {
      await invoke('update_comfyui', {
        workingDir: config.value.workingDir,
        pythonPath: config.value.pythonPath
      });
      addLog('system', 'ComfyUI update finished.');
    } catch (err) {
      addLog('stderr', `ComfyUI update failed: ${err}`);
      throw err;
    } finally {
      isUpdating.value = false;
    }
  }

  async function openOutputFolder() {
    try {
      await openComfyOutputFolder(config.value.workingDir, launchArgs.value);
    } catch (error) {
      toast.error('Could not open the output folder', {
        description: String(error)
      });
    }
  }

  return {
    config,
    processStatus,
    logs,
    isTerminalOpen,
    isUpdating,
    errorMessage,
    hasComfyDirectory,
    launchArgs,
    localSetupMessage,
    loadConfig,
    saveConfig,
    selectComfyDir,
    selectPythonDir,
    selectPythonFile,
    addLog,
    clearLogs,
    initTauriListeners,
    startServer,
    stopServer,
    restartServer,
    injectBridge,
    checkComfyUpdate,
    updateComfy,
    openOutputFolder
  };
});
