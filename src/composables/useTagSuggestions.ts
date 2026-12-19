import {
  getPromptTokenRange,
  replacePromptToken,
  type PromptTokenRange
} from '@/services/promptAutocomplete';
import { searchTags, type AutocompleteItem } from '@/services/tagAutocomplete';
import { useLauncherStore } from '@/stores/launcherStore';
import { getCaretCoordinates } from '@/utils/caretCoordinates';
import {
  nextTick,
  onBeforeUnmount,
  ref,
  useTemplateRef,
  watch,
  type Ref
} from 'vue';

type TextField = HTMLInputElement | HTMLTextAreaElement;

const DROPDOWN_MAX_WIDTH = 320;
const DROPDOWN_MAX_HEIGHT = 224;
const VIEWPORT_MARGIN = 8;
const CARET_GAP = 4;
const SEARCH_DELAY_MS = 140;
const BLUR_CLOSE_DELAY_MS = 150;

export function useTagSuggestions(
  text: Ref<string>,
  field: () => TextField | null
) {
  const launcherStore = useLauncherStore();
  const suggestionList = useTemplateRef<HTMLElement>('suggestionList');
  const suggestions = ref<AutocompleteItem[]>([]);
  const activeIndex = ref(0);
  const dropdownStyle = ref<Record<string, string>>({});
  let activeRange: PromptTokenRange | null = null;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchController: AbortController | undefined;

  function closeSuggestions() {
    clearTimeout(searchTimer);
    searchController?.abort();
    suggestions.value = [];
  }

  function closeSuggestionsAfterBlur() {
    setTimeout(closeSuggestions, BLUR_CLOSE_DELAY_MS);
  }

  function updateDropdownPosition(input: TextField) {
    const rect = input.getBoundingClientRect();
    const caret = getCaretCoordinates(input, input.selectionStart ?? 0);
    const width = Math.min(
      DROPDOWN_MAX_WIDTH,
      window.innerWidth - VIEWPORT_MARGIN * 2
    );
    const caretTop = rect.top + input.clientTop + caret.top;
    const below = caretTop + caret.height + CARET_GAP;
    const top =
      below + DROPDOWN_MAX_HEIGHT <= window.innerHeight
        ? below
        : Math.max(VIEWPORT_MARGIN, caretTop - CARET_GAP - DROPDOWN_MAX_HEIGHT);
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(
        rect.left + input.clientLeft + caret.left,
        window.innerWidth - width - VIEWPORT_MARGIN
      )
    );
    dropdownStyle.value = {
      top: `${top}px`,
      left: `${left}px`,
      width: `${width}px`
    };
  }

  function scheduleSuggestions() {
    clearTimeout(searchTimer);
    searchController?.abort();
    const input = field();
    if (!input || !launcherStore.config.autocompleteEnabled) {
      return closeSuggestions();
    }
    const range = getPromptTokenRange(input.value, input.selectionStart ?? 0);
    if (!range) return closeSuggestions();
    activeRange = range;
    updateDropdownPosition(input);
    searchTimer = setTimeout(async () => {
      const controller = new AbortController();
      searchController = controller;
      try {
        const items = await searchTags(
          range.query,
          launcherStore.config.autocompleteLimit,
          range.mode,
          launcherStore.config.autocompleteAlgorithm
        );
        if (controller.signal.aborted) return;
        suggestions.value = items;
        activeIndex.value = 0;
      } catch {
        suggestions.value = [];
      }
    }, SEARCH_DELAY_MS);
  }

  function selectSuggestion(item: AutocompleteItem) {
    if (!activeRange) return;
    const result = replacePromptToken(
      text.value,
      activeRange,
      item.insert_text,
      launcherStore.config
    );
    text.value = result.text;
    closeSuggestions();
    void nextTick(() => {
      const input = field();
      input?.focus();
      input?.setSelectionRange(result.cursor, result.cursor);
    });
  }

  function handleSuggestionKeydown(event: KeyboardEvent) {
    const count = suggestions.value.length;
    if (count === 0) return false;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      activeIndex.value = (activeIndex.value + step + count) % count;
    } else if (event.key === 'Tab' || event.key === 'Enter') {
      const item = suggestions.value[activeIndex.value];
      if (item) selectSuggestion(item);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      closeSuggestions();
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  }

  watch(activeIndex, () => {
    void nextTick(() => {
      suggestionList.value
        ?.querySelector<HTMLElement>(`[data-index="${activeIndex.value}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    });
  });

  onBeforeUnmount(closeSuggestions);

  return {
    suggestions,
    activeIndex,
    dropdownStyle,
    scheduleSuggestions,
    closeSuggestionsAfterBlur,
    selectSuggestion,
    handleSuggestionKeydown
  };
}
