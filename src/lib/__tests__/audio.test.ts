import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAudioLevel,
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
  resampleLinear,
} from '../audio';

test('float32ToPcm16Base64 and pcm16Base64ToFloat32 round-trip within 16-bit precision', () => {
  const input = new Float32Array([-1, -0.5, 0, 0.25, 0.75, 1]);
  const encoded = float32ToPcm16Base64(input, 16000, 16000);
  const decoded = pcm16Base64ToFloat32(encoded);

  assert.equal(decoded.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decoded[i] - input[i]) < 0.001);
  }
});

test('float32ToPcm16Base64 clamps out-of-range samples and resamples 48kHz to 16kHz', () => {
  const samples = new Float32Array(480);
  samples.fill(2.5);
  const encoded = float32ToPcm16Base64(samples, 48000, 16000);
  const decoded = pcm16Base64ToFloat32(encoded);

  assert.equal(decoded.length, 160);
  assert.ok(decoded[0] <= 1 && decoded[0] > 0.99);

  const downsampled = resampleLinear(new Float32Array([0, 0.5, 1, 0.5, 0, -0.5]), 48000, 16000);
  assert.equal(downsampled.length, 2);
});

test('computeAudioLevel returns 0 for silence and bounded level for signal', () => {
  assert.equal(computeAudioLevel(new Float32Array(128)), 0);
  const loud = new Float32Array(128).fill(0.8);
  assert.equal(computeAudioLevel(loud), 1);
  const quiet = new Float32Array(128).fill(0.1);
  const level = computeAudioLevel(quiet);
  assert.ok(level > 0.3 && level < 0.35);
});
