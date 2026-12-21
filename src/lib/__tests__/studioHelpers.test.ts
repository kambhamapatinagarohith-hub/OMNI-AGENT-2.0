import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSupportedAnalyzeDoc,
  normalizeAudioMimeType,
  parseStructuredAnalysisBullets,
  resolveTranslationLanguage,
} from '../studioHelpers';
import { resolveAllowedModel } from '../prompts';

test('resolveAllowedModel supports all requested Gemini tiers and legacy aliases', () => {
  assert.equal(resolveAllowedModel('gemini-4-carbon'), 'gemini-4-carbon');
  assert.equal(resolveAllowedModel('gemini-4-neon'), 'gemini-4-neon');
  assert.equal(resolveAllowedModel('gemini-helium'), 'gemini-helium');
  assert.equal(resolveAllowedModel('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
  assert.equal(resolveAllowedModel('gemini-3.1-flash-lite'), 'gemini-3.5-flash-lite');
  assert.equal(resolveAllowedModel('gemini-4-hydrogen'), 'gemini-4-hydrogen');
  assert.equal(resolveAllowedModel('unknown-model'), 'gemini-helium');
});

test('resolveTranslationLanguage resolves known codes and falls back safely', () => {
  assert.equal(resolveTranslationLanguage('te').label, 'Telugu');
  assert.equal(resolveTranslationLanguage('JA').label, 'Japanese');
  assert.equal(resolveTranslationLanguage('xx-invalid').code, 'es');
});

test('normalizeAudioMimeType maps common extensions and MIME aliases', () => {
  assert.equal(normalizeAudioMimeType('meeting.mp3', 'audio/mp3'), 'audio/mpeg');
  assert.equal(normalizeAudioMimeType('clip.m4a', ''), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('voice.wav', 'audio/x-wav'), 'audio/wav');
  assert.equal(normalizeAudioMimeType('sample.ogg', 'audio/ogg; codecs=opus'), 'audio/ogg');
});

test('isSupportedAnalyzeDoc validates PDF, Word, Excel, and PowerPoint files', () => {
  assert.equal(isSupportedAnalyzeDoc('report.pdf'), true);
  assert.equal(isSupportedAnalyzeDoc('proposal.DOCX'), true);
  assert.equal(isSupportedAnalyzeDoc('budget.xlsx'), true);
  assert.equal(isSupportedAnalyzeDoc('deck.pptx'), true);
  assert.equal(isSupportedAnalyzeDoc('malware.exe'), false);
});

test('parseStructuredAnalysisBullets extracts clean markdown bullets', () => {
  const bullets = parseStructuredAnalysisBullets(
    '## Summary\n- **Revenue** grew 18% year-over-year\n* Operating margin expanded to 24%\n- ok',
  );
  assert.deepEqual(bullets, [
    'Revenue grew 18% year-over-year',
    'Operating margin expanded to 24%',
  ]);
});
