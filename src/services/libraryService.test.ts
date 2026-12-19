import { describe, expect, it } from 'vitest';
import { isBooruMediaUrl, isWebviewOnlyUrl } from './libraryService';

describe('isBooruMediaUrl', () => {
  it.each([
    ['http://booru-image.localhost/?url=x', true],
    ['booru-image://localhost/?url=x', true],
    ['https://cdn.example.com/image.png', false]
  ])('%s → %s', (url, expected) => {
    expect(isBooruMediaUrl(url)).toBe(expected);
  });
});

describe('isWebviewOnlyUrl', () => {
  it.each([
    ['http://booru-image.localhost/?url=x', true],
    ['http://koharu-library.localhost/thumb/a.jpg', true],
    ['http://koharu-image.localhost/full/abc?session=1', true],
    ['koharu-image://localhost/full/abc', true],
    ['http://127.0.0.1:8188/view?filename=a.png', false]
  ])('%s → %s', (url, expected) => {
    expect(isWebviewOnlyUrl(url)).toBe(expected);
  });
});
