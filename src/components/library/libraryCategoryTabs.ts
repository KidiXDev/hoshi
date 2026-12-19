import { Layers, Sparkles, User } from '@lucide/vue';
import type { Component } from 'vue';

export type LibraryCategoryTab = 'prompts' | 'loras' | 'characters';

export const LIBRARY_CATEGORY_TABS: Array<{
  id: LibraryCategoryTab;
  label: string;
  icon: Component;
}> = [
  { id: 'prompts', label: 'Prompts', icon: Sparkles },
  { id: 'loras', label: 'LoRAs', icon: Layers },
  { id: 'characters', label: 'Characters', icon: User }
];
