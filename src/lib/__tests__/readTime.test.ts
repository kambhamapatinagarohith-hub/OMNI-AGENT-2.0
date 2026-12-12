import test from 'node:test';
import assert from 'node:assert/strict';
import { countReadableWords, estimateReadTime } from '../readTime.ts';

test('countReadableWords handles empty strings, whitespace, and Markdown syntax cleanly', () => {
  assert.equal(countReadableWords(''), 0);
  assert.equal(countReadableWords('   \n\t  '), 0);
  assert.equal(countReadableWords('### Hello **world**!\nCheck [the guide](https://example.com/a/b/c).'), 5);
  assert.equal(countReadableWords('```ts\nconst x = 1;\n```'), 3);
});

test('estimateReadTime computes < 1 min read and rounded minute estimates accurately', () => {
  const empty = estimateReadTime('   ');
  assert.equal(empty.words, 0);
  assert.equal(empty.label, '');

  const shortText = Array.from({ length: 25 }, (_, i) => `word${i}`).join(' ');
  const shortEst = estimateReadTime(shortText);
  assert.equal(shortEst.words, 25);
  assert.equal(shortEst.minutes, 0);
  assert.equal(shortEst.label, '< 1 min read');

  const mediumText = Array.from({ length: 200 }, (_, i) => `term${i}`).join(' ');
  const mediumEst = estimateReadTime(mediumText);
  assert.equal(mediumEst.words, 200);
  assert.equal(mediumEst.minutes, 1);
  assert.equal(mediumEst.seconds, 60);
  assert.equal(mediumEst.label, '1 min read');

  const longText = Array.from({ length: 1000 }, (_, i) => `item${i}`).join(' ');
  const longEst = estimateReadTime(longText);
  assert.equal(longEst.words, 1000);
  assert.equal(longEst.minutes, 5);
  assert.equal(longEst.label, '5 min read');
});

test('estimateReadTime respects custom wordsPerMinute and falls back safely on invalid WPM', () => {
  const text = Array.from({ length: 300 }, (_, i) => `w${i}`).join(' ');
  assert.equal(estimateReadTime(text, 100).label, '3 min read');
  assert.equal(estimateReadTime(text, 0).label, '2 min read');
});
