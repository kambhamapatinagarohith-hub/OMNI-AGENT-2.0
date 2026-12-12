import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { Content } from '@google/genai';
import {
  AUTONOMOUS_MAX_TASK_TOKENS,
  AutonomousOrchestrator,
} from '../autonomousRunner.ts';
import type { AutonomousTask } from '../autonomous.ts';
import { sanitizeIncomingConversation, type PersistedConversationRecord } from '../acprs.ts';
import { resolveOptimalModelForAutoMode } from '../intelligenceEngine.ts';
import {
  buildRollingSummaryFromTurns,
  optimizeConversationContext,
} from '../itms/contextOptimizer.ts';
import { PerUserTokenQuotaTracker } from '../rateLimitCache.ts';
import { compactContentsForRetry } from '../resilience.ts';
import {
  ServerWorkspaceStore,
  retainFairConversations,
  retainPriorityTasks,
} from '../serverStore.ts';
import { saveSessionsToStorage, type ChatSession } from '../sessions.ts';
import { MAX_CHAT_MESSAGES, validateChatRequestInput } from '../validation.ts';

function makeTempStore(): { store: ServerWorkspaceStore; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-opt-test-'));
  const store = new ServerWorkspaceStore(dir);
  return {
    store,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

function makeDummyTask(overrides: Partial<AutonomousTask> & { id: string }): AutonomousTask {
  const now = new Date().toISOString();
  const base: AutonomousTask = {
    id: overrides.id,
    objective: 'Verify financial reconciliation report',
    status: 'completed',
    triggerSource: 'manual',
    ownerEmail: 'alice@acme.com',
    tenantId: 'default',
    modelId: 'gemini-4-hydrogen',
    roleId: 'analyst',
    requiredResources: [],
    missingResources: [],
    planRationale: 'Automated verification workflow.',
    steps: [
      {
        id: 'step_1',
        order: 1,
        title: 'Collect metrics',
        description: 'Gather baseline data',
        agentId: 'research_analysis',
        toolName: 'knowledge_search',
        toolArgs: {},
        status: 'completed',
        dependsOn: [],
        requiresApproval: false,
        attempts: 1,
        maxRetries: 1,
      },
    ],
    outputs: [],
    executionLogs: [],
    createdAt: now,
    updatedAt: now,
  };
  return { ...base, ...overrides };
}

function makeDummyConversation(
  overrides: Partial<PersistedConversationRecord> & { id: string; ownerEmail: string }
): PersistedConversationRecord {
  const now = new Date().toISOString();
  const base: PersistedConversationRecord = {
    id: overrides.id,
    ownerEmail: overrides.ownerEmail,
    ownerId: `usr_${overrides.ownerEmail.split('@')[0]}`,
    tenantId: 'default',
    title: `Thread ${overrides.id}`,
    conversationType: 'standard',
    messages: [
      { id: 'm1', role: 'user', text: 'Hello', createdAt: now },
      { id: 'm2', role: 'assistant', text: 'Hi there!', createdAt: now },
    ],
    pinned: false,
    projectId: null,
    executionState: 'completed',
    agentActivities: [],
    artifacts: [],
    createdAt: now,
    updatedAt: now,
  };
  return { ...base, ...overrides };
}

describe('Unlimited Chat & Rolling Memory Optimization', () => {
  it('supports unlimited long conversations beyond old 80-message / 600K-char caps', () => {
    assert.ok(MAX_CHAT_MESSAGES >= 10_000);
    const messages = Array.from({ length: 320 }, (_, idx) => ({
      role: idx % 2 === 0 ? ('user' as const) : ('model' as const),
      text: `Message turn #${idx + 1}: ${'x'.repeat(2_200)}`,
    }));
    const totalChars = messages.reduce((sum, m) => sum + m.text.length, 0);
    assert.ok(totalChars > 600_000);
    const res = validateChatRequestInput({ messages });
    assert.equal(res.ok, true);
  });

  it('normalizes model role to assistant and preserves rollingSummary + totalMessageCount on ACPRS records', () => {
    const msgs = Array.from({ length: 30 }, (_, idx) => ({
      id: `m_${idx}`,
      role: idx % 2 === 0 ? ('user' as const) : ('model' as unknown as 'assistant'),
      text: `Important architectural decision #${idx}: always enforce tenant isolation on queries.`,
      createdAt: new Date(Date.now() + idx * 1000).toISOString(),
    }));
    const rec = sanitizeIncomingConversation({
      id: 'conv_long_acprs',
      ownerEmail: 'alice@acme.com',
      ownerId: 'usr_alice',
      raw: {
        title: 'Long thread',
        messages: msgs,
        rollingSummary: 'Enforce strict tenant isolation on all workspace queries.',
      },
    });
    assert.ok(rec);
    assert.equal(rec.messages.length, 30);
    assert.equal(rec.messages[1].role, 'assistant');
    assert.equal(rec.totalMessageCount, 30);
    assert.ok(rec.rollingSummary?.includes('tenant isolation'));
  });

  it('builds rolling summary and retrieves lexically relevant historical turns in 140-turn chats', () => {
    const contents: Content[] = [];
    for (let i = 0; i < 140; i += 1) {
      if (i === 8) {
        contents.push({
          role: 'user',
          parts: [
            {
              text: 'Please remember our custom Kubernetes Ingress annotation timeout is 180 seconds for SAP OData sync.',
            },
          ],
        });
        contents.push({
          role: 'model',
          parts: [
            {
              text: 'Understood: SAP OData Ingress timeout must stay at 180 seconds.',
            },
          ],
        });
        continue;
      }
      contents.push({
        role: 'user',
        parts: [{ text: `Routine status update number ${i} discussing dashboard charts.` }],
      });
      contents.push({
        role: 'model',
        parts: [{ text: `Acknowledged routine chart item ${i}.` }],
      });
    }
    contents.push({
      role: 'user',
      parts: [{ text: 'What Kubernetes Ingress annotation timeout did we configure for SAP OData?' }],
    });

    const summary = buildRollingSummaryFromTurns(contents.slice(0, 60));
    assert.ok(summary && summary.length > 20);

    const opt = optimizeConversationContext({
      contents,
      currentPrompt: 'What Kubernetes Ingress annotation timeout did we configure for SAP OData?',
      mode: 'balanced',
      historyTokenBudget: 4_500,
      activePromptTokenBudget: 1_500,
      compactionStage: 'moderate',
    });

    const joined = opt.contents
      .map((c) => c.parts?.map((p) => ('text' in p ? p.text : '')).join(' ') ?? '')
      .join('\n');
    assert.ok(joined.includes('180 seconds'), 'Lexical retrieval should surface early matching turn');
    assert.ok(opt.tokensSaved > 0);
  });

  it('preserves rolling memory summary when compactContentsForRetry shrinks payloads', () => {
    const turns: Content[] = [
      {
        role: 'user',
        parts: [{ text: '[CONVERSATION SUMMARY] Strictly retain AES-256-GCM encryption across services.' }],
      },
    ];
    for (let i = 0; i < 14; i += 1) {
      turns.push({
        role: i % 2 === 0 ? 'user' : 'model',
        parts: [{ text: `Detailed enterprise specification block #${i}: strictly keep AES-256-GCM encryption.` }],
      });
    }
    turns.push({ role: 'user', parts: [{ text: 'Final request: generate checklist.' }] });

    const compacted = compactContentsForRetry(turns, 'aggressive');
    const serialized = JSON.stringify(compacted);
    assert.ok(serialized.includes('[CONVERSATION SUMMARY]'));
    assert.ok(serialized.includes('generate checklist'));
  });
});

describe('Token Quota, Auto Model Routing & LocalStorage Fallback', () => {
  it('enforces per-user hourly token and request quotas while isolating users and granting privileged multipliers', () => {
    const tracker = new PerUserTokenQuotaTracker({
      windowMs: 60_000,
      hourlyTokenLimit: 10_000,
      hourlyRequestLimit: 10,
      privilegedMultiplier: 3,
    });
    const now = Date.now();

    const ok1 = tracker.check('alice@acme.com', { nowMs: now });
    assert.equal(ok1.allowed, true);
    tracker.recordUsage('alice@acme.com', 10_500, now);

    const blocked = tracker.check('alice@acme.com', { nowMs: now + 100 });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.reason, 'token_quota');
    assert.ok(blocked.retryAfterSec >= 10);

    // Bob remains unaffected by Alice's quota
    const bobOk = tracker.check('bob@acme.com', { nowMs: now + 100 });
    assert.equal(bobOk.allowed, true);

    // Privileged identity receives 3x multiplier (30,000 tokens)
    const adminAllowed = tracker.check('alice@acme.com', { isPrivileged: true, nowMs: now + 200 });
    assert.equal(adminAllowed.allowed, true);
    assert.equal(adminAllowed.limitTokensWindow, 30_000);
  });

  it('routes economy simple single-agent non-doc queries to gemini-3.5-flash-lite and preserves pro for complex work', () => {
    assert.equal(
      resolveOptimalModelForAutoMode({
        requestedModel: 'gemini-4-hydrogen',
        thinkingMode: 'auto',
        itmsMode: 'economy',
        complexity: 'simple',
        needsMultiAgent: false,
        hasDocuments: false,
      }),
      'gemini-3.5-flash-lite'
    );

    assert.equal(
      resolveOptimalModelForAutoMode({
        requestedModel: 'gemini-4-hydrogen',
        thinkingMode: 'auto',
        itmsMode: 'economy',
        complexity: 'simple',
        needsMultiAgent: false,
        hasDocuments: true,
      }),
      'gemini-4-hydrogen'
    );

    assert.equal(
      resolveOptimalModelForAutoMode({
        requestedModel: 'gemini-4-hydrogen',
        thinkingMode: 'deep',
        itmsMode: 'economy',
        complexity: 'simple',
        needsMultiAgent: false,
        hasDocuments: false,
      }),
      'gemini-4-hydrogen'
    );

    assert.equal(
      resolveOptimalModelForAutoMode({
        requestedModel: 'gemini-4-hydrogen',
        thinkingMode: 'auto',
        itmsMode: 'economy',
        complexity: 'simple',
        needsMultiAgent: false,
        hasDocuments: false,
        isFlashLiteBreakerOpen: true,
      }),
      'gemini-4-hydrogen'
    );
  });

  it('compacts older sessions with partiallyHydrated flag when browser localStorage throws QuotaExceededError', () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const storageMap = new Map<string, string>();
    let setCalls = 0;

    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, val: string) => {
          setCalls += 1;
          if (setCalls <= 2) {
            throw new DOMException('QuotaExceededError');
          }
          storageMap.set(k, val);
        },
        removeItem: (k: string) => {
          storageMap.delete(k);
        },
      },
    };

    try {
      const now = new Date().toISOString();
      const hugeMsgs = Array.from({ length: 40 }, (_, i) => ({
        id: `m_${i}`,
        role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
        text: `Message #${i}`,
        createdAt: now,
      }));
      const sessions: ChatSession[] = [
        {
          id: 'active_sess',
          title: 'Active',
          projectId: null,
          pinned: false,
          messages: hugeMsgs,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'older_sess',
          title: 'Older Long Chat',
          projectId: null,
          pinned: false,
          messages: hugeMsgs,
          createdAt: now,
          updatedAt: now,
        },
      ];
      saveSessionsToStorage(sessions, 'u_alice');

      const sessionEntry = [...storageMap.entries()].find(([k]) =>
        k.startsWith('omniagent_sessions_v1')
      );
      assert.ok(sessionEntry?.[1], 'Tier 2 fallback should succeed and save compacted sessions');
      const parsed = JSON.parse(sessionEntry[1]) as ChatSession[];
      const older = parsed.find((s) => s.id === 'older_sess');
      assert.ok(older);
      assert.equal(older.partiallyHydrated, true);
      assert.equal(older.totalMessageCount, 40);
      assert.equal(older.messages.length, 20);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});

describe('Autonomous Pause/Continue & Store Retention', () => {
  it('supports cooperative pause, resume, and follow-up validation on AutonomousOrchestrator', async () => {
    const { store, cleanup } = makeTempStore();
    try {
      const orchestrator = new AutonomousOrchestrator(store);
      assert.ok(AUTONOMOUS_MAX_TASK_TOKENS >= 300_000);

      const runningTask = makeDummyTask({
        id: 'task_pause_1',
        status: 'running',
        steps: [
          {
            id: 's1',
            order: 1,
            title: 'Analyze data',
            description: 'Step 1',
            agentId: 'research_analysis',
            toolName: 'knowledge_search',
            toolArgs: {},
            status: 'completed',
            dependsOn: [],
            requiresApproval: false,
            attempts: 1,
            maxRetries: 1,
          },
          {
            id: 's2',
            order: 2,
            title: 'Draft brief',
            description: 'Step 2',
            agentId: 'report_generation',
            toolName: 'generate_report',
            toolArgs: {},
            status: 'running',
            dependsOn: ['s1'],
            requiresApproval: false,
            attempts: 1,
            maxRetries: 1,
          },
        ],
      });
      store.upsertTask(runningTask);

      const paused = orchestrator.pauseTask('task_pause_1', 'alice@acme.com');
      assert.equal(paused.status, 'paused');
      assert.ok(paused.pausedAt);
      assert.equal(paused.steps[0].status, 'completed');
      assert.equal(paused.steps[1].status, 'pending');

      await assert.rejects(
        () =>
          orchestrator.continueTask({
            taskId: 'task_pause_1',
            followUpObjective: '   ',
            actor: 'alice@acme.com',
          }),
        /Follow-up objective is required/
      );
    } finally {
      cleanup();
    }
  });

  it('retains active/paused tasks ahead of completed tasks and guarantees fair multi-user conversation quotas', () => {
    const oldCompleted = Array.from({ length: 15 }, (_, i) =>
      makeDummyTask({
        id: `done_${i}`,
        status: 'completed',
        updatedAt: new Date(Date.now() + 100_000 + i).toISOString(),
      })
    );
    const olderPaused = makeDummyTask({
      id: 'paused_keep_me',
      status: 'paused',
      updatedAt: new Date(Date.now() - 10_000_000).toISOString(),
    });
    const retainedTasks = retainPriorityTasks([...oldCompleted, olderPaused], 5);
    assert.equal(retainedTasks.length, 5);
    assert.ok(retainedTasks.some((t) => t.id === 'paused_keep_me'));

    // Heavy user has 45 unpinned newer chats; light user has 10 older chats (including 1 pinned)
    const heavyConvs = Array.from({ length: 45 }, (_, i) =>
      makeDummyConversation({
        id: `heavy_${i}`,
        ownerEmail: 'heavy@acme.com',
        updatedAt: new Date(Date.now() + 10_000 + i).toISOString(),
      })
    );
    const lightConvs = Array.from({ length: 10 }, (_, i) =>
      makeDummyConversation({
        id: `light_${i}`,
        ownerEmail: 'light@acme.com',
        pinned: i === 0,
        updatedAt: new Date(Date.now() - 500_000 + i).toISOString(),
      })
    );

    const fair = retainFairConversations([...heavyConvs, ...lightConvs], 30);
    assert.equal(fair.length, 30);
    const lightSurviving = fair.filter((c) => c.ownerEmail === 'light@acme.com');
    assert.ok(lightSurviving.length >= 10, 'Fair per-user retention should protect light user chats');
    assert.ok(lightSurviving.some((c) => c.id === 'light_0' && c.pinned));
  });
});
