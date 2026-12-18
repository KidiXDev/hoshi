import type { FormattedSpan, LogLevel } from '../utils/logFormatter';
import type { WorkflowProfile } from './workflow';

export type PromptAutocompleteSource = 'tag' | 'word';

export type ProcessStatus =
  | 'stopped'
  | 'starting'
  | 'stopping'
  | 'running'
  | 'error';

export interface LauncherConfig {
  workingDir: string;
  pythonPath: string;
  args: string;
  serverUrl: string;
  autoStart: boolean;
  closeToTray: boolean;
  autocompleteEnabled: boolean;
  autocompleteAlgorithm: 'fuzzy' | 'contains' | 'prefix';
  autocompleteLimit: number;
  autocompleteReplaceUnderscores: boolean;
  autocompleteIncludeArtistPrefix: boolean;
  autocompleteEscapeParentheses: boolean;
  wordAutocompleteEnabled: boolean;
  promptAutocompleteSource: Record<WorkflowProfile, PromptAutocompleteSource>;
  promptEditorMode: boolean;
}

export interface ComfyCommit {
  id: string;
  summary: string;
  author: string;
  timestamp: number;
}

export interface ComfyUpdateStatus {
  version: string;
  branch: string;
  commit: string;
  remoteCommit: string;
  ahead: number;
  behind: number;
  commits: ComfyCommit[];
}

export type LogStream = 'stdout' | 'stderr' | 'system';

export type LogStreamFilter = 'all' | LogStream;

export interface LogEntry {
  id: number;
  stream: LogStream;
  message: string;
  timestamp: number;
  time: string;
  level: LogLevel;
  spans: FormattedSpan[];
}
