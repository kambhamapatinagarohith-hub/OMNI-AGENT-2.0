import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildChatWsUrl,
  getReconnectDelayMs,
  parseWsChatServerMessage,
} from '../wsChat.ts';

test('buildChatWsUrl maps https to wss and http to ws on /ws', () => {
  assert.equal(
    buildChatWsUrl({ protocol: 'https:', host: 'example.com' }),
    'wss://example.com/ws'
  );
  assert.equal(
    buildChatWsUrl({ protocol: 'http:', host: 'localhost:3000' }),
    'ws://localhost:3000/ws'
  );
});

test('getReconnectDelayMs applies bounded exponential backoff', () => {
  assert.equal(getReconnectDelayMs(0), 500);
  assert.equal(getReconnectDelayMs(1), 1000);
  assert.equal(getReconnectDelayMs(2), 2000);
  assert.equal(getReconnectDelayMs(3), 4000);
  assert.equal(getReconnectDelayMs(4), 5000);
  assert.equal(getReconnectDelayMs(10), 5000);
});

test('parseWsChatServerMessage safely parses valid frames and ignores malformed input', () => {
  assert.equal(parseWsChatServerMessage(''), null);
  assert.equal(parseWsChatServerMessage('{bad json'), null);
  assert.deepEqual(
    parseWsChatServerMessage('{"type":"delta","requestId":"r1","text":"hi"}'),
    { type: 'delta', requestId: 'r1', text: 'hi' }
  );
});
