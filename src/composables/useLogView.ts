import { computed, ref } from 'vue';
import { useLauncherStore } from '../stores/launcherStore';
import type { LogStreamFilter } from '../types/launcher';

const MAX_VISIBLE_LOGS = 500;

export function useLogView(isVisible: () => boolean = () => true) {
  const launcherStore = useLauncherStore();
  const filterText = ref('');
  const streamFilter = ref<LogStreamFilter>('all');

  const filteredLogs = computed(() => {
    if (!isVisible()) return [];
    const search = filterText.value.trim().toLowerCase();
    const stream = streamFilter.value;
    if (stream === 'all' && !search)
      return launcherStore.logs.slice(-MAX_VISIBLE_LOGS);
    return launcherStore.logs.filter(
      (log) =>
        (stream === 'all' || log.stream === stream) &&
        (!search || log.message.toLowerCase().includes(search))
    );
  });

  function copyAllLogs() {
    const text = launcherStore.logs
      .map(
        (log) => `[${log.time}] [${log.stream.toUpperCase()}] ${log.message}`
      )
      .join('\n');
    void navigator.clipboard.writeText(text);
  }

  return { filterText, streamFilter, filteredLogs, copyAllLogs };
}
