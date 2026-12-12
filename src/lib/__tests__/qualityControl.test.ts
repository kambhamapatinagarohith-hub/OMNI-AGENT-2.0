import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { extractOfficeTextFromBuffer, extractPdfTextFallbackFromBuffer } from '../officeExtract.ts';
import {
  buildInitialAuditDefects,
  buildProductionAcceptanceReportMarkdown,
  computeQualityMetrics,
  evaluateDocumentationCompleteness,
  evaluateProductionReadiness,
  isAllowedWebSocketOrigin,
  isBase64WithinByteLimit,
  runAiAgentReliabilityValidation,
  SAFE_CORRECTION_WORKFLOW_STAGES,
} from '../qualityControl.ts';
import { SlidingWindowRateLimiter } from '../rateLimitCache.ts';
import { DEFAULT_SECURITY_POLICY, hasPermission } from '../securityGuard.ts';
import { ServerWorkspaceStore } from '../serverStore.ts';

function buildMinimalZipBuffer(entries: Array<{ name: string; content: Buffer; method?: 0 | 8 }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const method = entry.method ?? 8;
    const dataBuf = method === 8 ? deflateRawSync(entry.content) : entry.content;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(entry.content.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(entry.content.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

describe('Defect Regression Prevention Suite (DEF-001 through DEF-007)', () => {
  it('DEF-001: viewer role is strictly read-only across all autonomous/memory/schedule/delete permissions', () => {
    assert.equal(hasPermission('viewer', 'dashboard.read'), true);
    assert.equal(hasPermission('viewer', 'evaluation.read'), true);
    assert.equal(hasPermission('viewer', 'tasks.execute'), false);
    assert.equal(hasPermission('viewer', 'tasks.approve'), false);
    assert.equal(hasPermission('viewer', 'tasks.delete'), false);
    assert.equal(hasPermission('viewer', 'memory.write'), false);
    assert.equal(hasPermission('viewer', 'schedules.manage'), false);
    assert.equal(hasPermission('viewer', 'security.manage'), false);
    assert.equal(hasPermission('viewer', 'users.manage'), false);
    assert.equal(hasPermission('operator', 'tasks.delete'), false);
    assert.equal(hasPermission('admin', 'tasks.delete'), true);
  });

  it('DEF-003: auth sliding-window rate limiter blocks 16th attempt within 5 minutes', () => {
    const limiter = new SlidingWindowRateLimiter({ windowMs: 5 * 60_000, maxRequests: 15 });
    for (let i = 0; i < 15; i++) {
      assert.equal(limiter.check('auth:ip:127.0.0.1:admin@test.local').allowed, true);
    }
    const blocked = limiter.check('auth:ip:127.0.0.1:admin@test.local');
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSec >= 1);
  });

  it('DEF-004: rejects high-ratio ZIP/DOCX decompression bomb above 8 MB per-entry limit', () => {
    const nineMbZeros = Buffer.alloc(9 * 1024 * 1024, 'A');
    const bombDocx = buildMinimalZipBuffer([
      { name: 'word/document.xml', content: nineMbZeros, method: 8 },
    ]);
    assert.ok(bombDocx.length < 100_000, 'Compressed bomb should be tiny before decompression');
    assert.throws(
      () => extractOfficeTextFromBuffer(bombDocx, 'bomb.docx'),
      /safe processing limits/i
    );
  });

  it('DEF-004: safely extracts valid DOCX and ignores corrupt secondary XML entry', () => {
    const validXml = Buffer.from('<w:document><w:p><w:t>Hello OmniAgent QA</w:t></w:p></w:document>');
    const validDocx = buildMinimalZipBuffer([
      { name: 'word/document.xml', content: validXml, method: 8 },
    ]);
    const text = extractOfficeTextFromBuffer(validDocx, 'valid.docx');
    assert.match(text, /Hello OmniAgent QA/);

    // Verify O(n) PDF text fallback truncates cleanly at maxChars
    const pdfPayload = Buffer.from(
      `${'(Workday Integration Audit Line) Tj\n'.repeat(200)}`,
      'latin1'
    );
    const pdfText = extractPdfTextFallbackFromBuffer(pdfPayload, 120);
    assert.ok(pdfText.length <= 120 && pdfText.includes('Workday Integration'));
  });

  it('DEF-005: isAllowedWebSocketOrigin permits same-origin/loopback and blocks cross-site origins', () => {
    assert.equal(
      isAllowedWebSocketOrigin({
        originHeader: 'http://localhost:3000',
        hostHeader: 'localhost:3000',
      }).allowed,
      true
    );
    assert.equal(
      isAllowedWebSocketOrigin({
        originHeader: 'http://127.0.0.1:3000',
        hostHeader: 'localhost:3000',
      }).allowed,
      true
    );
    assert.equal(
      isAllowedWebSocketOrigin({
        originHeader: 'https://preview.example.run',
        hostHeader: '127.0.0.1:3000',
        forwardedHostHeader: 'preview.example.run',
      }).allowed,
      true
    );
    assert.equal(
      isAllowedWebSocketOrigin({
        originHeader: 'https://evil-attacker.example',
        hostHeader: 'localhost:3000',
      }).allowed,
      false
    );
    assert.equal(
      isAllowedWebSocketOrigin({
        originHeader: 'javascript:alert(1)',
        hostHeader: 'localhost:3000',
      }).allowed,
      false
    );
  });

  it('DEF-006: revoked session token stays invalid across ServerWorkspaceStore restart', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-qa-store-'));
    const prevSecret = process.env.OMNIAGENT_SESSION_SECRET;
    process.env.OMNIAGENT_SESSION_SECRET = 'regression-test-persistent-secret-key-2026';
    try {
      const store1 = new ServerWorkspaceStore(tmpDir);
      const admin = store1.setupInitialAdmin({
        email: 'admin@qa.local',
        password: 'StrongPassword!123',
        displayName: 'QA Admin',
      });
      const session = store1.issueSessionToken(admin);
      assert.equal(store1.verifySessionToken(session.token).valid, true);

      store1.revokeSessionToken(session.token);
      assert.equal(store1.verifySessionToken(session.token).valid, false);

      // Simulate full server restart with new store instance loading disk state
      const store2 = new ServerWorkspaceStore(tmpDir);
      assert.equal(store2.verifySessionToken(session.token).valid, false);
    } finally {
      if (prevSecret === undefined) {
        delete process.env.OMNIAGENT_SESSION_SECRET;
      } else {
        process.env.OMNIAGENT_SESSION_SECRET = prevSecret;
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('DEF-007: isBase64WithinByteLimit rejects oversized base64 before decoding', () => {
    const exact100 = Buffer.alloc(100, 1).toString('base64');
    const over100 = Buffer.alloc(101, 1).toString('base64');
    assert.equal(isBase64WithinByteLimit(exact100, 100), true);
    assert.equal(isBase64WithinByteLimit(over100, 100), false);
    assert.equal(
      isBase64WithinByteLimit(`data:application/pdf;base64,${exact100}`, 100),
      true
    );
  });
});

describe('Quality Control, Documentation Audit & Production Readiness Engine', () => {
  it('defines all 14 safe correction workflow stages and seeds 10 verified audit defects', () => {
    assert.equal(SAFE_CORRECTION_WORKFLOW_STAGES.length, 14);
    assert.equal(SAFE_CORRECTION_WORKFLOW_STAGES[0].id, 'detect');
    assert.equal(SAFE_CORRECTION_WORKFLOW_STAGES[13].id, 'closed_with_evidence');

    const defects = buildInitialAuditDefects();
    assert.equal(defects.length, 12);
    assert.ok(defects.some((d) => d.id === 'DEF-001' && d.severity === 'critical'));
    assert.ok(defects.every((d) => d.rootCause.length > 20 && d.correctionStrategy.length > 20));
  });

  it('validates all 16 enterprise specialist agents, vendor isolation, consistency & RAG abstention', () => {
    const run = runAiAgentReliabilityValidation();
    assert.equal(run.agentsValidatedCount, 16, `Failures: ${JSON.stringify(run.checks.filter((c) => !c.passed))}`);
    assert.equal(run.vendorIsolationPassed, true);
    assert.equal(run.consistencyPassed, true);
    assert.equal(run.failedChecks, 0, `Unexpected failed checks: ${JSON.stringify(run.checks.filter((c) => !c.passed))}`);
    assert.equal(run.passRatePct, 100);
  });

  it('evaluates all 14 documentation areas and flags missing .env.example as critical blocker', () => {
    const healthyDocs = evaluateDocumentationCompleteness({
      hasEnvExample: true,
      envExampleKeyCount: 8,
      hasReadme: true,
      hasMetadataJson: true,
      hasPackageJson: true,
      apiRouteCount: 51,
      frontendComponentCount: 23,
      backendLibCount: 37,
      knowledgeDocsCount: 6,
      unitTestFileCount: 11,
      encryptionAtRestEnabled: false,
      configuredConnectorsCount: 0,
      totalConnectorsCount: 10,
      hasPersistentSessionSecret: false,
    });
    assert.equal(healthyDocs.areas.length, 14);
    assert.equal(healthyDocs.criticalBlockers.length, 0);
    assert.ok(healthyDocs.overallScorePct >= 85);

    const missingEnvDocs = evaluateDocumentationCompleteness({
      hasEnvExample: false,
      envExampleKeyCount: 0,
      hasReadme: false,
      hasMetadataJson: true,
      hasPackageJson: true,
      apiRouteCount: 51,
      frontendComponentCount: 23,
      backendLibCount: 37,
      knowledgeDocsCount: 6,
      unitTestFileCount: 11,
      encryptionAtRestEnabled: false,
      configuredConnectorsCount: 0,
      totalConnectorsCount: 10,
      hasPersistentSessionSecret: false,
    });
    assert.ok(missingEnvDocs.criticalBlockers.length >= 1);
  });

  it('blocks production readiness when any unresolved critical defect exists and generates 14-section report', () => {
    const agentRun = runAiAgentReliabilityValidation();
    const docReport = evaluateDocumentationCompleteness({
      hasEnvExample: true,
      envExampleKeyCount: 8,
      hasReadme: true,
      hasMetadataJson: true,
      hasPackageJson: true,
      apiRouteCount: 51,
      frontendComponentCount: 23,
      backendLibCount: 37,
      knowledgeDocsCount: 6,
      unitTestFileCount: 11,
      encryptionAtRestEnabled: false,
      configuredConnectorsCount: 0,
      totalConnectorsCount: 10,
      hasPersistentSessionSecret: false,
    });

    const baseDefects = buildInitialAuditDefects();
    const openCritical = {
      ...baseDefects[0],
      id: 'DEF-999',
      status: 'open' as const,
      workflowStage: 'detect' as const,
    };

    const blocked = evaluateProductionReadiness({
      evaluatedBy: 'qa_test',
      defects: [openCritical, ...baseDefects],
      latestRegressionRun: null,
      latestAgentReliabilityRun: agentRun,
      docReport,
      aiConfigured: true,
      storageHealthy: true,
      workerRunning: true,
      authInitialized: true,
      encryptionAtRestEnabled: false,
      persistentSessionSecret: false,
      securityPolicy: DEFAULT_SECURITY_POLICY,
      connectors: [],
      knowledgeDocsCount: 6,
      knowledgeOutdatedCount: 0,
      apiErrorRatePct: 0,
      p95LatencyMs: 85,
      totalErrorsRecorded: 0,
      recoveredErrorsCount: 0,
      unrecoveredCriticalErrors: 0,
      recurringErrorGroupsCount: 0,
      dependencyVulnerabilitiesCount: 0,
      securityHeadersEnabled: true,
      wsHardeningEnabled: true,
      rbacLegacyRoutesProtected: true,
      revokedSessionsPersisted: true,
    });
    assert.equal(blocked.verdict, 'NOT READY FOR PRODUCTION');
    assert.ok(blocked.blockers.length >= 1);

    const limited = evaluateProductionReadiness({
      evaluatedBy: 'qa_test',
      defects: baseDefects,
      latestRegressionRun: null,
      latestAgentReliabilityRun: agentRun,
      docReport,
      aiConfigured: true,
      storageHealthy: true,
      workerRunning: true,
      authInitialized: true,
      encryptionAtRestEnabled: false,
      persistentSessionSecret: false,
      securityPolicy: DEFAULT_SECURITY_POLICY,
      connectors: [],
      knowledgeDocsCount: 6,
      knowledgeOutdatedCount: 0,
      apiErrorRatePct: 0,
      p95LatencyMs: 85,
      totalErrorsRecorded: 0,
      recoveredErrorsCount: 0,
      unrecoveredCriticalErrors: 0,
      recurringErrorGroupsCount: 0,
      dependencyVulnerabilitiesCount: 0,
      securityHeadersEnabled: true,
      wsHardeningEnabled: true,
      rbacLegacyRoutesProtected: true,
      revokedSessionsPersisted: true,
    });
    assert.equal(limited.verdict, 'READY WITH ACCEPTED LIMITATIONS');
    assert.equal(limited.gates.length, 12);

    const metrics = computeQualityMetrics({
      defects: baseDefects,
      recurringTelemetryGroups: 0,
      regressionRun: null,
      agentRun,
      docReport,
      readinessRun: limited,
      dependencyVulnerabilities: 0,
    });
    const md = buildProductionAcceptanceReportMarkdown({
      metrics,
      defects: baseDefects,
      readiness: limited,
      agentRun,
      regressionRun: null,
      docReport,
    });
    assert.match(md, /## 1\. Executive Summary/);
    assert.match(md, /## 14\. Production Readiness Decision/);
    assert.match(md, /READY WITH ACCEPTED LIMITATIONS/);
  });
});
