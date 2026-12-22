export interface DiffPart {
  kind: 'same' | 'removed' | 'added';
  text: string;
}

const MAX_TABLE_CELLS = 25_000_000;
const SEPARATOR = /^[\s\p{P}]+$/u;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });

const splitWords = (text: string) =>
  Array.from(segmenter.segment(text), ({ segment }) => segment);

function readable(prompt: string): string {
  try {
    return JSON.stringify(JSON.parse(prompt), null, 2);
  } catch {
    return prompt.trim();
  }
}

function diffWords(before: string[], after: string[]): DiffPart[] {
  if (before.length * after.length > MAX_TABLE_CELLS)
    return [
      { kind: 'removed', text: before.join('') },
      { kind: 'added', text: after.join('') }
    ];

  const width = after.length + 1;
  const shared = new Uint32Array((before.length + 1) * width);
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      const cell = i * width + j;
      shared[cell] =
        before[i] === after[j]
          ? shared[cell + width + 1] + 1
          : Math.max(shared[cell + width], shared[cell + 1]);
    }
  }

  const parts: DiffPart[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    const cell = i * width + j;
    if (i < before.length && before[i] === after[j]) {
      parts.push({ kind: 'same', text: before[i] });
      i++;
      j++;
    } else if (
      j === after.length ||
      (i < before.length && shared[cell + width] >= shared[cell + 1])
    ) {
      parts.push({ kind: 'removed', text: before[i++] });
    } else {
      parts.push({ kind: 'added', text: after[j++] });
    }
  }
  return parts;
}

function groupChanges(parts: DiffPart[]): DiffPart[] {
  const grouped: DiffPart[] = [];
  let removed = '';
  let added = '';
  let gap = '';

  const push = (kind: DiffPart['kind'], text: string) => {
    const last = grouped.at(-1);
    if (!text) return;
    if (last?.kind === kind) last.text += text;
    else grouped.push({ kind, text });
  };
  const flush = () => {
    push('removed', removed);
    push('added', added);
    push('same', gap);
    removed = added = gap = '';
  };

  for (const { kind, text } of parts) {
    if (kind === 'same') {
      if (removed && added && SEPARATOR.test(text)) {
        gap += text;
        continue;
      }
      flush();
      push('same', text);
      continue;
    }
    removed += gap;
    added += gap;
    gap = '';
    if (kind === 'removed') removed += text;
    else added += text;
  }
  flush();
  return grouped;
}

export function diffPrompts(before: string, after: string): DiffPart[] {
  const old = splitWords(readable(before));
  const next = splitWords(readable(after));
  const shorter = Math.min(old.length, next.length);
  let start = 0;
  while (start < shorter && old[start] === next[start]) start++;
  let end = 0;
  while (end < shorter - start && old.at(-1 - end) === next.at(-1 - end)) end++;

  return groupChanges([
    { kind: 'same', text: old.slice(0, start).join('') },
    ...diffWords(
      old.slice(start, old.length - end),
      next.slice(start, next.length - end)
    ),
    { kind: 'same', text: old.slice(old.length - end).join('') }
  ]);
}
