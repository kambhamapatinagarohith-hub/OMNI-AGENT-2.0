import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSseBuffer } from '../sse.ts';

test('parseSseBuffer parses complete SSE events and retains trailing incomplete frame', () => {
  const chunk1 =
    'data: {"type":"meta","model":"gemini-4-hydrogen","roleId":"general","roleLabel":"General Expert"}\n\n' +
    'data: {"type":"delta","text":"Hello "}\n\n' +
    'data: {"type":"delta","text":"wor';

  const first = parseSseBuffer(chunk1);
  assert.equal(first.events.length, 2);
  assert.equal(first.events[0].type, 'meta');
  assert.deepEqual(first.events[1], { type: 'delta', text: 'Hello ' });
  assert.equal(first.remainder, 'data: {"type":"delta","text":"wor');

  const chunk2 = first.remainder + 'ld!"}\n\ndata: {"type":"done","text":"Hello world!","toolCalls":[],"updatedNotes":[],"notesMutated":false,"model":"gemini-4-hydrogen","roleId":"general","roleLabel":"General Expert"}\n\n';
  const second = parseSseBuffer(chunk2);
  assert.equal(second.events.length, 2);
  assert.deepEqual(second.events[0], { type: 'delta', text: 'world!' });
  assert.equal(second.events[1].type, 'done');
  assert.equal(second.remainder, '');
});

test('parseSseBuffer normalizes CRLF frames and ignores empty/malformed frames', () => {
  const raw =
    ': heartbeat\r\n\r\n' +
    'data: {not-valid-json}\r\n\r\n' +
    'data: {"type":"error","error":"Rate limit reached"}\r\n\r\n';

  const parsed = parseSseBuffer(raw);
  assert.equal(parsed.events.length, 1);
  assert.deepEqual(parsed.events[0], {
    type: 'error',
    error: 'Rate limit reached',
  });
  assert.equal(parsed.remainder, '');
});
