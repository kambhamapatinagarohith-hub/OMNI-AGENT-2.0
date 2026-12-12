import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_FRIENDLY_ERROR_MESSAGE,
  classifyErrorCategory,
  toUserFriendlyError,
} from '../errors.ts';
import { detectEnterpriseDomain } from '../intelligenceEngine.ts';
import { buildSystemInstruction } from '../prompts.ts';
import {
  ERROR_KNOWLEDGE_BASE,
  SystemMonitor,
  matchKnowledgeBase,
  sanitizeDiagnosticText,
} from '../systemTelemetry.ts';
import {
  InFlightDeduplicator,
  MAX_CHAT_MESSAGES,
  MAX_PROMPT_CHARS,
  buildQuickRequestSignature,
  isSafeHref,
  validateAndNormalizeAiResponse,
  validateChatRequestInput,
} from '../validation.ts';

describe('systemTelemetry', () => {
  it('redacts API keys, Bearer tokens, passwords, emails, and internal paths', () => {
    const dirty =
      'Failed with key AIzaSyD1234567890abcdef and Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig for user admin@acme.com at /app/applet/server.ts:42 password=supersecret';
    const clean = sanitizeDiagnosticText(dirty);
    assert.ok(!clean.includes('AIzaSyD1234567890abcdef'));
    assert.ok(!clean.includes('eyJhbGciOiJIUzI1NiJ9'));
    assert.ok(!clean.includes('admin@acme.com'));
    assert.ok(!clean.includes('/app/applet/server.ts'));
    assert.ok(!clean.includes('supersecret'));
    assert.ok(clean.includes('[REDACTED_KEY]'));
    assert.ok(clean.includes('Bearer [REDACTED_TOKEN]'));
    assert.ok(clean.includes('[REDACTED_EMAIL]'));
  });

  it('matches known recurring error signatures in Error Knowledge Repository', () => {
    assert.ok(ERROR_KNOWLEDGE_BASE.length >= 10);
    assert.equal(matchKnowledgeBase('HTTP 503 UNAVAILABLE high demand')?.id, 'kb_high_demand_503');
    assert.equal(matchKnowledgeBase('429 RESOURCE_EXHAUSTED quota')?.id, 'kb_rate_limit_429');
    assert.equal(matchKnowledgeBase('Request timed out 504')?.id, 'kb_timeout_504');
    assert.equal(matchKnowledgeBase('PDF extraction failed: corrupt archive')?.id, 'kb_document_extraction');
    assert.equal(matchKnowledgeBase('401 Unauthorized session expired')?.id, 'kb_auth_expired');
  });

  it('tracks structured errors, recovery rates, latency percentiles, and component status', () => {
    const monitor = new SystemMonitor(Date.now() - 60_000);
    monitor.setDependencyChecks({
      aiConfigured: true,
      storageHealthy: true,
      storageMessage: 'Healthy',
      workerRunning: true,
    });

    monitor.recordApiRequest({ path: '/api/health', statusCode: 200, durationMs: 12 });
    monitor.recordApiRequest({ path: '/api/chat', statusCode: 200, durationMs: 120 });
    monitor.recordApiRequest({ path: '/api/chat', statusCode: 200, durationMs: 240 });

    const rec1 = monitor.recordError({
      category: 'ai_model',
      component: 'ChatAPI',
      severity: 'low',
      recoveryStatus: 'fallback_used',
      summary: 'Recovered from 503 high demand spike',
      requestId: 'req_1',
    });
    assert.ok(rec1.errorId.startsWith('err_'));
    assert.equal(rec1.knowledgeId, 'kb_high_demand_503');

    monitor.recordError({
      category: 'document',
      component: 'DocumentExtractAPI',
      severity: 'medium',
      recoveryStatus: 'failed',
      summary: 'Corrupt docx upload',
      requestId: 'req_2',
    });

    monitor.recordAiGeneration({
      durationMs: 1500,
      succeeded: true,
      retriesUsed: 2,
      fallbackUsed: true,
    });
    monitor.recordDuplicatePrevented();

    const snap = monitor.getDiagnosticsSnapshot();
    assert.equal(snap.metrics.totalApiRequests, 3);
    assert.equal(snap.metrics.apiP50Ms, 120);
    assert.equal(snap.metrics.aiRetriesCount, 2);
    assert.equal(snap.metrics.aiFallbacksCount, 1);
    assert.equal(snap.metrics.recoveryRatePct, 50);
    assert.equal(snap.metrics.fileProcessingFailures, 1);
    assert.equal(snap.metrics.duplicatesPrevented, 1);
    assert.equal(snap.recentErrors.length, 2);
    assert.equal(snap.knowledgeBase[0].occurrences, 1);

    const pub = monitor.getPublicHealth();
    assert.equal(pub.ok, true);
    assert.equal(pub.checks.aiConfigured, true);
    assert.equal(pub.checks.workerRunning, true);
  });

  it('degrades AI Service status when unconfigured or repeated failures occur', () => {
    const monitor = new SystemMonitor();
    monitor.setDependencyChecks({
      aiConfigured: false,
      storageHealthy: true,
      storageMessage: 'OK',
      workerRunning: false,
    });
    const snap = monitor.getDiagnosticsSnapshot();
    const aiComp = snap.components.find((c) => c.id === 'aiService');
    assert.equal(aiComp?.status, 'attention');
    assert.equal(snap.overallStatus, 'attention');
  });
});

describe('validation', () => {
  it('rejects missing, empty, invalid-role, or oversized chat payloads', () => {
    assert.equal(validateChatRequestInput(null).ok, false);
    assert.equal(validateChatRequestInput({}).ok, false);
    assert.equal(validateChatRequestInput({ messages: [] }).ok, false);
    assert.equal(
      validateChatRequestInput({ messages: [{ role: 'user', text: '   ' }] }).ok,
      false
    );
    assert.equal(
      validateChatRequestInput({ messages: [{ role: 'system', text: 'hi' }] }).ok,
      false
    );

    const longHistory = Array.from({ length: 150 }, (_, idx) => ({
      role: idx % 2 === 0 ? 'user' : 'assistant',
      text: `Unlimited turn ${idx}`,
    }));
    const resMany = validateChatRequestInput({ messages: longHistory });
    assert.equal(resMany.ok, true);
    if (resMany.ok) assert.equal(resMany.messageCount, 150);

    const resLong = validateChatRequestInput({
      messages: [{ role: 'user', text: 'a'.repeat(MAX_PROMPT_CHARS + 1) }],
    });
    assert.equal(resLong.ok, false);
    if (!resLong.ok) {
      assert.equal(resLong.code, 'prompt_too_long');
      assert.equal(resLong.httpStatus, 413);
    }
  });

  it('accepts valid payloads using either text or content fields', () => {
    const r1 = validateChatRequestInput({
      messages: [{ role: 'user', text: 'Compare Workday and SAP SuccessFactors' }],
    });
    assert.equal(r1.ok, true);

    const r2 = validateChatRequestInput({
      messages: [{ role: 'user', content: 'Explain ServiceNow Flow Designer' }],
    });
    assert.equal(r2.ok, true);
  });

  it('validates and auto-closes unclosed Markdown code fences without altering valid text', () => {
    const empty = validateAndNormalizeAiResponse('   \n\n  ');
    assert.equal(empty.isEmpty, true);

    const dangling = validateAndNormalizeAiResponse('```ts\nconst x = 1;\n');
    assert.equal(dangling.isEmpty, false);
    assert.equal(dangling.wasNormalized, true);
    assert.ok(dangling.fixes.includes('closed_unterminated_code_fence'));
    assert.ok(dangling.text.endsWith('```'));

    const valid = validateAndNormalizeAiResponse('## Summary\n\n```sql\nSELECT 1;\n```');
    assert.equal(valid.wasNormalized, false);
    assert.equal(valid.text, '## Summary\n\n```sql\nSELECT 1;\n```');
  });

  it('blocks unsafe link protocols (XSS protection)', () => {
    assert.equal(isSafeHref('https://docs.workday.com'), true);
    assert.equal(isSafeHref('http://example.com/page'), true);
    assert.equal(isSafeHref('mailto:support@example.com'), true);
    assert.equal(isSafeHref('#section-1'), true);
    assert.equal(isSafeHref('/local/path'), true);

    assert.equal(isSafeHref('javascript:alert(1)'), false);
    assert.equal(isSafeHref('JAVASCRIPT:void(0)'), false);
    assert.equal(isSafeHref('data:text/html,<script>alert(1)</script>'), false);
    assert.equal(isSafeHref('vbscript:msgbox(1)'), false);
    assert.equal(isSafeHref('//evil.example.com'), false);
    assert.equal(isSafeHref(''), false);
  });

  it('deduplicates concurrent in-flight keys and releases cleanly', () => {
    const dedup = new InFlightDeduplicator();
    const now = 10_000;
    assert.equal(dedup.tryAcquire('k1', 5000, now), true);
    assert.equal(dedup.tryAcquire('k1', 5000, now + 1000), false);
    assert.equal(dedup.tryAcquire('k1', 5000, now + 6000), true);
    dedup.release('k1');
    assert.equal(dedup.tryAcquire('k1', 5000, now + 6001), true);

    const sigA = buildQuickRequestSignature(['hello', 1, 'gemini-4-hydrogen']);
    const sigB = buildQuickRequestSignature(['hello', 1, 'gemini-4-hydrogen']);
    const sigC = buildQuickRequestSignature(['world', 1, 'gemini-4-hydrogen']);
    assert.equal(sigA, sigB);
    assert.notEqual(sigA, sigC);
  });
});

describe('toUserFriendlyError', () => {
  it('returns plain-language messages without leaking technical stack or API key details', () => {
    const offline = toUserFriendlyError(new Error('fetch failed'), { isOffline: true });
    assert.equal(offline.category, 'network');
    assert.equal(offline.retryable, true);
    assert.ok(offline.message.toLowerCase().includes('offline'));

    const highDemand = toUserFriendlyError(
      Object.assign(new Error('503 UNAVAILABLE {"error":{"message":"high demand"}}'), { status: 503 }),
      { errorId: 'err_abc', context: 'chat' }
    );
    assert.equal(highDemand.errorId, 'err_abc');
    assert.equal(highDemand.retryable, true);
    assert.ok(!highDemand.message.includes('{'));

    const unknown = toUserFriendlyError(new Error('TypeError: Cannot read properties of undefined'));
    assert.equal(unknown.message, DEFAULT_FRIENDLY_ERROR_MESSAGE);

    const auth = toUserFriendlyError(Object.assign(new Error('Unauthorized'), { status: 401 }));
    assert.equal(auth.category, 'auth');
    assert.equal(auth.retryable, false);

    assert.equal(classifyErrorCategory(new Error('PDF extraction failed')), 'document');
  });
});

describe('enterprise domain detection & prompts', () => {
  it('detects Workday, ServiceNow, and multi-platform integration queries accurately', () => {
    const wd = detectEnterpriseDomain('How do I configure a Workday EIB with an ISSG security policy?');
    assert.equal(wd.id, 'workday');
    assert.equal(wd.isMultiPlatform, false);

    const snow = detectEnterpriseDomain('Build a ServiceNow HRSD Flow Designer integration with CMDB');
    assert.equal(snow.id, 'servicenow');

    const cross = detectEnterpriseDomain('Integrate Workday HCM with SAP S/4HANA and ServiceNow HRSD');
    assert.equal(cross.isMultiPlatform, true);
    assert.ok(cross.matchedPlatforms.includes('Workday'));
    assert.ok(cross.matchedPlatforms.includes('SAP'));
    assert.ok(cross.matchedPlatforms.includes('ServiceNow'));

    const sysPrompt = buildSystemInstruction('enterprise_architect', snow.directive);
    assert.ok(sysPrompt.includes('ServiceNow Intelligence'));
    assert.ok(sysPrompt.includes('Detected Domain Focus'));
    assert.ok(sysPrompt.includes('Verified information'));
  });
});
