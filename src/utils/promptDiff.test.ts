import { describe, expect, it } from 'vitest';
import { diffPrompts, type DiffPart } from './promptDiff';

const side = (parts: DiffPart[], hidden: DiffPart['kind']) =>
  parts
    .filter((part) => part.kind !== hidden)
    .map((part) => part.text)
    .join('');

describe('diffPrompts', () => {
  it('groups a replaced phrase into one removal and one addition', () => {
    expect(
      diffPrompts(
        '1girl, red coat, park bench, snow, smile',
        '1girl, red coat, tropical beach, sand, smile'
      )
    ).toEqual([
      { kind: 'same', text: '1girl, red coat, ' },
      { kind: 'removed', text: 'park bench, snow' },
      { kind: 'added', text: 'tropical beach, sand' },
      { kind: 'same', text: ', smile' }
    ]);
  });

  it('marks an insertion without touching its neighbours', () => {
    expect(diffPrompts('a girl smiles', 'a tall girl smiles')).toEqual([
      { kind: 'same', text: 'a ' },
      { kind: 'added', text: 'tall ' },
      { kind: 'same', text: 'girl smiles' }
    ]);
  });

  it('reports identical prompts as unchanged', () => {
    expect(diffPrompts('1girl, solo', ' 1girl, solo\n')).toEqual([
      { kind: 'same', text: '1girl, solo' }
    ]);
  });

  it.each([
    ['', '1girl'],
    ['1girl', ''],
    ['a b a b c', 'b a c b'],
    ['夜の庭で少女が笑う。', '昼の浜辺で少女が笑う。'],
    ['(red coat:1.2), {a|b}\nscore_7', 'score_7, (blue coat:1.3), {a|c}']
  ])('rebuilds both prompts from %j to %j', (before, after) => {
    const parts = diffPrompts(before, after);

    expect(side(parts, 'added')).toBe(before);
    expect(side(parts, 'removed')).toBe(after);
  });

  it('ignores formatting differences between Layout drafts', () => {
    const draft = { summary: { caption: 'A poster' }, items: [] };

    expect(
      diffPrompts(JSON.stringify(draft), JSON.stringify(draft, null, 4))
    ).toHaveLength(1);
  });
});
