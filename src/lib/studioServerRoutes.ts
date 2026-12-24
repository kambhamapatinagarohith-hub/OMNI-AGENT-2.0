import type http from 'node:http';
import type { Express, Request, Response } from 'express';
import { Modality, type LiveServerMessage } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import {
  getAudioGeminiClient,
  getDefaultGeminiClient,
  getLiveGeminiClient,
} from './geminiClients.ts';
import {
  extractDocExtension,
  isSupportedAnalyzeDoc,
  normalizeAudioMimeType,
  parseStructuredAnalysisBullets,
  resolveTranslationLanguage,
} from './studioHelpers.ts';
import { extractOfficeTextFromBuffer, extractPdfTextFallbackFromBuffer } from './officeExtract.ts';
import {
  buildInteractionsHistory,
  buildOmniAssistantSystemInstruction,
  resolveAssistantContext,
  resolveAssistantMode,
  resolveAssistantRole,
  resolveVerifiedAppAnswer,
  routeAssistantModel,
} from './omniAssistant.ts';
import { buildCompactSystemInstruction, resolveAllowedModel, resolveLiveVoice } from './prompts.ts';
import {
  isGoogleFastPool,
  sharedModelCircuitBreakers,
  sharedModelCooldowns,
  withTimedAttempt,
} from './resilience.ts';
import { adminAuth } from './firebase-admin.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  deleteScene3dForUid,
  listAiSessionsForUid,
  listDocumentAnalysesForUid,
  listScenes3dForUid,
  listTranscriptsForUid,
  listTranslationsForUid,
  saveDocumentAnalysis,
  saveScene3dPreset,
  saveTranscript,
  saveTranslation,
  upsertAiSessionWithMessage,
} from '../db/users.ts';

function extractTextFromInteraction(response: unknown): string {
  const res = response as {
    output_text?: string;
    steps?: Array<{
      type?: string;
      content?: Array<{ type?: string; text?: string }>;
    }>;
    outputs?: Array<{ type?: string; text?: string }>;
    output?: string;
    text?: string;
  };
  if (typeof res?.output_text === 'string' && res.output_text.trim()) {
    return res.output_text.trim();
  }
  if (Array.isArray(res?.steps)) {
    const stepParts: string[] = [];
    for (const step of res.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item?.type === 'text' && typeof item.text === 'string' && item.text.trim()) {
            stepParts.push(item.text);
          }
        }
      }
    }
    if (stepParts.length > 0) return stepParts.join('').trim();
  }
  if (Array.isArray(res?.outputs)) {
    const parts = res.outputs
      .filter((item) => item && item.type === 'text' && typeof item.text === 'string')
      .map((item) => item.text as string);
    if (parts.length > 0) return parts.join('\n').trim();
  }
  if (typeof res?.text === 'string' && res.text.trim()) return res.text.trim();
  if (typeof res?.output === 'string' && res.output.trim()) return res.output.trim();
  return '';
}

const assistantRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkAssistantRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowMs = 5 * 60_000;
  const maxRequests = 35;
  const key = ip || 'unknown';
  const entry = assistantRateBuckets.get(key);
  if (!entry || now >= entry.resetAt) {
    assistantRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (assistantRateBuckets.size > 2000) {
      for (const [k, v] of assistantRateBuckets) {
        if (now >= v.resetAt) assistantRateBuckets.delete(k);
      }
    }
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxRequests) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function recordGoogleModelSuccess(model: string): void {
  sharedModelCooldowns.markSuccess(model);
  const breakerKey = isGoogleFastPool(model) ? 'gemini-3.5-flash-lite' : model;
  sharedModelCircuitBreakers.get(breakerKey)?.recordSuccess();
}

function recordGoogleModelFailure(model: string, err: unknown): void {
  const tripped = sharedModelCooldowns.markFailure(model, err);
  if (tripped) {
    const breakerKey = isGoogleFastPool(model) ? 'gemini-3.5-flash-lite' : model;
    sharedModelCircuitBreakers.get(breakerKey)?.recordFailure(Date.now());
  }
}

function getSafeErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) {
    const msg = err.message.trim();
    if (/API_KEY|GEMINI_API_KEY/i.test(msg)) {
      return 'Gemini API key is not configured on the server.';
    }
    if (/403|PERMISSION_DENIED|billing|paid/i.test(msg)) {
      return 'This model requires an active paid API key or higher quota. Try switching to Balanced (Helium) or Fast (Flash Lite).';
    }
    if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
      return 'Rate limit reached. Please wait a moment and try again.';
    }
    return msg.slice(0, 240);
  }
  return fallback;
}

export interface StudioRouteOptions {
  verifyWorkspaceToken: (token: string) => { valid: boolean; email?: string; role?: string };
  requireWorkspaceAuth: (req: Request, res: Response, next: () => void) => void;
  isAllowedOrigin: (headers: {
    originHeader?: string;
    hostHeader?: string;
    forwardedHostHeader?: string;
  }) => { allowed: boolean };
}

export function registerStudioRoutes(app: Express, options: StudioRouteOptions): void {
  // 1. Multi-model Gemini chatbot route using Interactions API (`ai.interactions.create`)
  app.post('/api/studio/chat', options.requireWorkspaceAuth, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        message?: string;
        history?: Array<{ role?: string; text?: string }>;
        model?: string;
        roleId?: string;
      };
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) {
        res.status(400).json({ error: 'Message is required.' });
        return;
      }

      const requestedModel = resolveAllowedModel(body.model);
      const systemInstruction = buildCompactSystemInstruction(body.roleId);
      const historyTurns = Array.isArray(body.history)
        ? body.history
            .filter((t) => t && typeof t.text === 'string' && t.text.trim())
            .map((t) => ({
              role: (t.role === 'model' || t.role === 'assistant' ? 'assistant' : 'user') as
                | 'user'
                | 'assistant',
              text: t.text!,
            }))
        : [];
      const input = buildInteractionsHistory(historyTurns, message, 16);

      const ai = getDefaultGeminiClient();
      const candidates = [
        requestedModel,
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
      ].filter((m, idx, arr) => arr.indexOf(m) === idx);

      let text = '';
      let modelUsed = requestedModel;
      let lastError: unknown = null;
      const runCandidates = sharedModelCooldowns.selectHealthyGoogleCandidates(candidates);

      for (const candidate of runCandidates) {
        try {
          const timeoutMs = isGoogleFastPool(candidate) ? 12_000 : 6_000;
          const response = await withTimedAttempt(
            ai.interactions.create({
              model: candidate,
              system_instruction: systemInstruction,
              input: input as never,
              store: false,
            }),
            timeoutMs,
            candidate,
          );
          text = extractTextFromInteraction(response);
          modelUsed = resolveAllowedModel(candidate);
          if (text) {
            recordGoogleModelSuccess(candidate);
            break;
          }
        } catch (err) {
          recordGoogleModelFailure(candidate, err);
          lastError = err;
        }
      }

      if (!text) {
        res.status(502).json({
          error: getSafeErrorMessage(lastError, 'Unable to generate a response right now.'),
        });
        return;
      }

      res.json({
        text,
        modelUsed,
        fallbackUsed: modelUsed !== requestedModel,
      });
    } catch (error) {
      console.error('Studio chat error:', error);
      res.status(500).json({ error: getSafeErrorMessage(error, 'Chat request failed.') });
    }
  });

  // 1b. Contextual OMNI AI route (accessible on launch, guest preview, and every studio)
  app.post('/api/assistant/chat', async (req: Request, res: Response) => {
    try {
      const clientIp = String(
        req.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
          req.socket.remoteAddress ||
          'local',
      );
      const rate = checkAssistantRateLimit(clientIp);
      if (!rate.allowed) {
        res.status(429).json({
          error: `Too many OMNI AI requests. Please wait ${rate.retryAfterSec}s and try again.`,
        });
        return;
      }

      const body = (req.body ?? {}) as {
        message?: string;
        history?: Array<{ role?: string; text?: string }>;
        context?: string;
        roleId?: string;
        mode?: string;
        isGuest?: boolean;
      };
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) {
        res.status(400).json({ error: 'Message is required.' });
        return;
      }

      const contextId = resolveAssistantContext(body.context);
      const role = resolveAssistantRole(body.roleId);
      const mode = resolveAssistantMode(body.mode);
      const isGuest = Boolean(body.isGuest);

      // Instant, 100%-accurate verified response for canonical OMNI 2.0 questions
      const verifiedAnswer = resolveVerifiedAppAnswer(message, {
        contextId,
        isGuest,
      });
      if (verifiedAnswer) {
        res.json({
          text: verifiedAnswer,
          modelUsed: 'omni-verified-kb',
          contextId,
          roleId: role.id,
          fallbackUsed: false,
          verified: true,
        });
        return;
      }

      const selectedModel = routeAssistantModel(message, role.id, mode);
      const systemInstruction = buildOmniAssistantSystemInstruction(
        contextId,
        role.id,
        isGuest,
      );

      const historyTurns = Array.isArray(body.history)
        ? body.history
            .filter((t) => t && typeof t.text === 'string' && t.text.trim())
            .map((t) => ({
              role: (t.role === 'model' || t.role === 'assistant' ? 'assistant' : 'user') as
                | 'user'
                | 'assistant',
              text: t.text!,
            }))
        : [];
      const input = buildInteractionsHistory(historyTurns, message, 14);

      const ai = getDefaultGeminiClient();
      const candidates = [
        selectedModel,
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
      ].filter((m, idx, arr) => arr.indexOf(m) === idx);

      let text = '';
      let modelUsed = selectedModel;
      let lastError: unknown = null;
      const runCandidates = sharedModelCooldowns.selectHealthyGoogleCandidates(candidates);

      for (const candidate of runCandidates) {
        try {
          const timeoutMs = isGoogleFastPool(candidate) ? 12_000 : 6_000;
          const response = await withTimedAttempt(
            ai.interactions.create({
              model: candidate,
              system_instruction: systemInstruction,
              input: input as never,
              store: false,
            }),
            timeoutMs,
            candidate,
          );
          text = extractTextFromInteraction(response);
          modelUsed = candidate as typeof selectedModel;
          if (text) {
            recordGoogleModelSuccess(candidate);
            break;
          }
        } catch (err) {
          recordGoogleModelFailure(candidate, err);
          lastError = err;
        }
      }

      if (!text) {
        res.status(502).json({
          error: getSafeErrorMessage(lastError, 'OMNI AI could not respond right now.'),
        });
        return;
      }

      res.json({
        text,
        modelUsed,
        contextId,
        roleId: role.id,
        fallbackUsed: modelUsed !== selectedModel,
      });
    } catch (error) {
      console.error('OMNI Assistant chat error:', error);
      res.status(500).json({ error: getSafeErrorMessage(error, 'Technical assistant request failed.') });
    }
  });

  // 2. Document Analysis route (PDF, DOCX, XLSX, PPTX, CSV, TXT, MD) via gemini-helium
  app.post('/api/docs/analyze', options.requireWorkspaceAuth, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
        prompt?: string;
      };
      const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 180) : '';
      const base64Data = typeof body.base64Data === 'string' ? body.base64Data.trim() : '';
      const prompt =
        typeof body.prompt === 'string' && body.prompt.trim()
          ? body.prompt.trim().slice(0, 4000)
          : 'Provide a concise executive summary, key bullet points, and structured takeaways/data extracted from this document.';

      if (!fileName || !isSupportedAnalyzeDoc(fileName)) {
        res.status(400).json({
          error: 'Please upload a supported document (PDF, DOCX, XLSX, PPTX, CSV, TXT, or MD).',
        });
        return;
      }
      if (!base64Data) {
        res.status(400).json({ error: 'Document content is empty.' });
        return;
      }

      const rawBuffer = Buffer.from(base64Data, 'base64');
      if (rawBuffer.byteLength === 0 || rawBuffer.byteLength > 18 * 1024 * 1024) {
        res.status(400).json({ error: 'Document size must be between 1 byte and 18 MB.' });
        return;
      }

      const ext = extractDocExtension(fileName);
      const mimeType =
        typeof body.mimeType === 'string' && body.mimeType.trim()
          ? body.mimeType.trim().toLowerCase()
          : ext === 'pdf'
            ? 'application/pdf'
            : ext === 'docx'
              ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
              : ext === 'xlsx'
                ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                : ext === 'pptx'
                  ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
                  : 'text/plain';

      const ai = getDefaultGeminiClient();
      const systemInstruction =
        'You are OMNI 2.0 Document Analyst. Ground every claim strictly in the attached document. Structure your reply cleanly with: (1) Executive Summary, (2) Key Points (bulleted), and (3) Structured Data / Action Items.';

      let summary = '';
      let modelUsed = 'gemini-helium';

      // Attempt native multimodal document input for PDF (best fidelity)
      if (ext === 'pdf' && !sharedModelCooldowns.isInCooldown('gemini-helium')) {
        try {
          const response = await withTimedAttempt(
            ai.interactions.create({
              model: 'gemini-helium',
              system_instruction: systemInstruction,
              input: [
                { type: 'document', data: base64Data, mime_type: 'application/pdf' },
                { type: 'text', text: prompt },
              ] as never,
              store: false,
            }),
            6_000,
            'gemini-helium',
          );
          summary = extractTextFromInteraction(response);
          if (summary) recordGoogleModelSuccess('gemini-helium');
        } catch (pdfErr) {
          recordGoogleModelFailure('gemini-helium', pdfErr);
          console.warn('Inline PDF interaction fallback to text extraction:', pdfErr);
        }
      }

      // Extract clean text for Office formats (DOCX, XLSX, PPTX), plain text, or PDF fallback
      if (!summary) {
        let extractedText = '';
        if (ext === 'txt' || ext === 'md' || ext === 'csv') {
          extractedText = rawBuffer.toString('utf8').slice(0, 120_000);
        } else if (ext === 'pdf') {
          extractedText = extractPdfTextFallbackFromBuffer(rawBuffer, 120_000);
        } else {
          extractedText = extractOfficeTextFromBuffer(rawBuffer, fileName, 120_000);
        }

        if (!extractedText.trim()) {
          res.status(422).json({
            error: 'Could not extract readable text from this file. Please ensure it is not password-protected or corrupted.',
          });
          return;
        }

        const runDocModels = sharedModelCooldowns.selectHealthyGoogleCandidates([
          'gemini-helium',
          'gemini-3.5-flash-lite',
          'gemini-3.1-flash-lite',
        ]);
        let lastErr: unknown = null;
        for (const candidate of runDocModels) {
          try {
            const timeoutMs = isGoogleFastPool(candidate) ? 12_000 : 6_000;
            const response = await withTimedAttempt(
              ai.interactions.create({
                model: candidate,
                system_instruction: systemInstruction,
                input: [
                  {
                    type: 'text',
                    text: `Document Name: ${fileName}\nMIME Type: ${mimeType}\n\nUser Request: ${prompt}\n\nExtracted Document Content:\n${extractedText}`,
                  },
                ] as never,
                store: false,
              }),
              timeoutMs,
              candidate,
            );
            summary = extractTextFromInteraction(response);
            modelUsed = candidate;
            if (summary) {
              recordGoogleModelSuccess(candidate);
              break;
            }
          } catch (err) {
            recordGoogleModelFailure(candidate, err);
            lastErr = err;
          }
        }

        if (!summary) {
          res.status(502).json({
            error: getSafeErrorMessage(lastErr, 'Document analysis failed.'),
          });
          return;
        }
      }

      const keyPoints = parseStructuredAnalysisBullets(summary);
      res.json({
        fileName,
        mimeType,
        prompt,
        summary,
        keyPoints,
        modelUsed,
      });
    } catch (error) {
      console.error('Document analyze error:', error);
      res.status(500).json({ error: getSafeErrorMessage(error, 'Document analysis failed.') });
    }
  });

  // 3. Pre-recorded Audio File Transcription (`gemini-3.5-transcribe` on v1beta)
  app.post('/api/audio/transcribe', options.requireWorkspaceAuth, async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
        languageHint?: string;
      };
      const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 180) : 'audio.webm';
      const base64Data = typeof body.base64Data === 'string' ? body.base64Data.trim() : '';
      if (!base64Data) {
        res.status(400).json({ error: 'Audio data is required.' });
        return;
      }
      const approxBytes = Math.floor((base64Data.length * 3) / 4);
      if (approxBytes > 18 * 1024 * 1024) {
        res.status(400).json({ error: 'Audio file must be under 18 MB.' });
        return;
      }

      const mimeType = normalizeAudioMimeType(fileName, body.mimeType);
      const languagePrompt =
        typeof body.languageHint === 'string' && body.languageHint.trim()
          ? `Transcribe this audio verbatim (expected language: ${body.languageHint.trim().slice(0, 40)}). Output only the clean transcript with proper punctuation.`
          : 'Transcribe this audio verbatim. Output only the clean transcript with proper punctuation.';

      const audioAi = getAudioGeminiClient();
      const response = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          { type: 'audio', data: base64Data, mime_type: mimeType },
          { type: 'text', text: languagePrompt },
        ] as never,
        store: false,
      });

      const text = extractTextFromInteraction(response);
      res.json({
        text: text || '(No speech detected in audio.)',
        fileName,
        mimeType,
        modelUsed: 'gemini-3.5-transcribe',
      });
    } catch (error) {
      console.error('Audio transcription error:', error);
      res.status(500).json({ error: getSafeErrorMessage(error, 'Audio transcription failed.') });
    }
  });

  // 4. Protected Cloud SQL PostgreSQL persistence routes (Firebase ID token via requireAuth)
  app.get('/api/sql/summary', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const [transcriptRows, translationRows, docRows, sceneRows, sessionRows] = await Promise.all([
        listTranscriptsForUid(uid),
        listTranslationsForUid(uid),
        listDocumentAnalysesForUid(uid),
        listScenes3dForUid(uid),
        listAiSessionsForUid(uid),
      ]);
      res.json({
        transcripts: transcriptRows,
        translations: translationRows,
        documentAnalyses: docRows,
        scenes: sceneRows,
        sessions: sessionRows,
      });
    } catch (error) {
      console.error('Failed to fetch SQL summary:', error);
      res.status(500).json({ error: 'Unable to load saved records.' });
    }
  });

  app.get('/api/sql/transcripts', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const rows = await listTranscriptsForUid(req.user!.uid);
      res.json({ transcripts: rows });
    } catch (error) {
      console.error('Failed to list transcripts:', error);
      res.status(500).json({ error: 'Unable to load transcripts.' });
    }
  });

  app.post('/api/sql/transcripts', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        title?: string;
        mode?: string;
        sourceName?: string;
        language?: string;
        text?: string;
      };
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text) {
        res.status(400).json({ error: 'Transcript text is required.' });
        return;
      }
      const mode = body.mode === 'file' ? 'file' : 'live';
      const title =
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim()
          : `${mode === 'file' ? 'Audio File' : 'Live'} Transcript`;

      const row = await saveTranscript(req.user!.uid, req.user!.email ?? '', {
        title,
        mode,
        sourceName: typeof body.sourceName === 'string' ? body.sourceName : undefined,
        language: typeof body.language === 'string' ? body.language : undefined,
        text,
      });
      res.status(201).json({ transcript: row });
    } catch (error) {
      console.error('Failed to save transcript:', error);
      res.status(500).json({ error: 'Unable to save transcript.' });
    }
  });

  app.get('/api/sql/translations', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const rows = await listTranslationsForUid(req.user!.uid);
      res.json({ translations: rows });
    } catch (error) {
      console.error('Failed to list translations:', error);
      res.status(500).json({ error: 'Unable to load translations.' });
    }
  });

  app.post('/api/sql/translations', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        targetLanguage?: string;
        voiceName?: string;
        sourceText?: string;
        translatedText?: string;
      };
      const sourceText = typeof body.sourceText === 'string' ? body.sourceText.trim() : '';
      const translatedText = typeof body.translatedText === 'string' ? body.translatedText.trim() : '';
      if (!sourceText && !translatedText) {
        res.status(400).json({ error: 'Translation text is required.' });
        return;
      }
      const row = await saveTranslation(req.user!.uid, req.user!.email ?? '', {
        targetLanguage: typeof body.targetLanguage === 'string' ? body.targetLanguage : 'es',
        voiceName: typeof body.voiceName === 'string' ? body.voiceName : 'Zephyr',
        sourceText: sourceText || '(speech)',
        translatedText: translatedText || '(translation)',
      });
      res.status(201).json({ translation: row });
    } catch (error) {
      console.error('Failed to save translation:', error);
      res.status(500).json({ error: 'Unable to save translation.' });
    }
  });

  app.get('/api/sql/doc-analyses', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const rows = await listDocumentAnalysesForUid(req.user!.uid);
      res.json({ documentAnalyses: rows });
    } catch (error) {
      console.error('Failed to list doc analyses:', error);
      res.status(500).json({ error: 'Unable to load document analyses.' });
    }
  });

  app.post('/api/sql/doc-analyses', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        fileName?: string;
        mimeType?: string;
        prompt?: string;
        summary?: string;
        keyPoints?: string[];
      };
      if (!body.fileName || !body.summary) {
        res.status(400).json({ error: 'fileName and summary are required.' });
        return;
      }
      const row = await saveDocumentAnalysis(req.user!.uid, req.user!.email ?? '', {
        fileName: body.fileName,
        mimeType: body.mimeType || 'application/octet-stream',
        prompt: body.prompt || 'Summary',
        summary: body.summary,
        keyPoints: Array.isArray(body.keyPoints) ? body.keyPoints.filter((k) => typeof k === 'string') : [],
      });
      res.status(201).json({ documentAnalysis: row });
    } catch (error) {
      console.error('Failed to save document analysis:', error);
      res.status(500).json({ error: 'Unable to save document analysis.' });
    }
  });

  app.get('/api/sql/scenes', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const rows = await listScenes3dForUid(req.user!.uid);
      res.json({ scenes: rows });
    } catch (error) {
      console.error('Failed to list scenes:', error);
      res.status(500).json({ error: 'Unable to load 3D scenes.' });
    }
  });

  app.post('/api/sql/scenes', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        name?: string;
        modelPreset?: string;
        environmentPreset?: string;
        config?: {
          wireframe?: boolean;
          autoRotate?: boolean;
          exposure?: number;
          accentColor?: string;
          cameraPosition?: [number, number, number];
        };
      };
      if (!body.name?.trim() || !body.modelPreset?.trim()) {
        res.status(400).json({ error: 'Scene name and modelPreset are required.' });
        return;
      }
      const row = await saveScene3dPreset(req.user!.uid, req.user!.email ?? '', {
        name: body.name.trim(),
        modelPreset: body.modelPreset.trim(),
        environmentPreset: body.environmentPreset?.trim() || 'studio',
        config: body.config ?? {},
      });
      res.status(201).json({ scene: row });
    } catch (error) {
      console.error('Failed to save 3D scene:', error);
      res.status(500).json({ error: 'Unable to save 3D scene.' });
    }
  });

  app.delete('/api/sql/scenes/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const sceneId = Number(req.params.id);
      if (!Number.isInteger(sceneId) || sceneId <= 0) {
        res.status(400).json({ error: 'Invalid scene id.' });
        return;
      }
      const deleted = await deleteScene3dForUid(req.user!.uid, sceneId);
      if (!deleted) {
        res.status(404).json({ error: 'Scene not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Failed to delete 3D scene:', error);
      res.status(500).json({ error: 'Unable to delete 3D scene.' });
    }
  });

  app.post('/api/sql/sessions/sync', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        externalId?: string;
        title?: string;
        modelId?: string;
        roleId?: string;
        userText?: string;
        assistantText?: string;
      };
      if (!body.externalId || !body.userText || !body.assistantText) {
        res.status(400).json({ error: 'Session externalId, userText, and assistantText are required.' });
        return;
      }
      const session = await upsertAiSessionWithMessage(req.user!.uid, req.user!.email ?? '', {
        externalId: body.externalId,
        title: body.title?.trim() || body.userText.slice(0, 60),
        modelId: resolveAllowedModel(body.modelId),
        roleId: body.roleId?.trim() || 'general',
        userText: body.userText,
        assistantText: body.assistantText,
      });
      res.status(201).json({ session });
    } catch (error) {
      console.error('Failed to sync AI session:', error);
      res.status(500).json({ error: 'Unable to sync conversation.' });
    }
  });
}

async function authenticateLiveWs(
  clientWs: WebSocket,
  request: http.IncomingMessage,
  verifyWorkspaceToken: StudioRouteOptions['verifyWorkspaceToken'],
): Promise<boolean> {
  const tryToken = async (token: string): Promise<boolean> => {
    const wsResult = verifyWorkspaceToken(token);
    if (wsResult.valid) return true;
    try {
      await adminAuth.verifyIdToken(token);
      return true;
    } catch {
      return false;
    }
  };

  const authHeader =
    typeof request.headers.authorization === 'string' ? request.headers.authorization : '';
  if (authHeader.startsWith('Bearer ')) {
    const ok = await tryToken(authHeader.slice(7).trim());
    if (ok) return true;
  }

  return await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      clientWs.off('message', onMsg);
      resolve(false);
    }, 5000);
    const onMsg = (raw: WebSocket.RawData) => {
      clearTimeout(timer);
      clientWs.off('message', onMsg);
      try {
        const parsed = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (parsed.type === 'auth' && typeof parsed.token === 'string' && parsed.token.trim()) {
          void tryToken(parsed.token.trim()).then(resolve);
          return;
        }
      } catch {
        // Ignore malformed auth frame
      }
      resolve(false);
    };
    clientWs.once('close', () => {
      clearTimeout(timer);
      resolve(false);
    });
    clientWs.on('message', onMsg);
  });
}

export function attachStudioWebSockets(
  httpServer: http.Server,
  options: Pick<StudioRouteOptions, 'verifyWorkspaceToken' | 'isAllowedOrigin'>,
): void {
  const translateWss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const transcribeWss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  translateWss.on('error', (err) => console.error('Live translate WS error:', err));
  transcribeWss.on('error', (err) => console.error('Live transcribe WS error:', err));

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const requestUrl = new URL(
        request.url ?? '/',
        `http://${request.headers.host ?? 'localhost'}`,
      );
      if (
        requestUrl.pathname !== '/ws/live-translate' &&
        requestUrl.pathname !== '/ws/live-transcribe'
      ) {
        return;
      }

      const originCheck = options.isAllowedOrigin({
        originHeader: typeof request.headers.origin === 'string' ? request.headers.origin : undefined,
        hostHeader: typeof request.headers.host === 'string' ? request.headers.host : undefined,
        forwardedHostHeader:
          typeof request.headers['x-forwarded-host'] === 'string'
            ? request.headers['x-forwarded-host']
            : undefined,
      });
      if (!originCheck.allowed) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      if (requestUrl.pathname === '/ws/live-translate') {
        translateWss.handleUpgrade(request, socket, head, (ws) => {
          translateWss.emit('connection', ws, request);
        });
      } else {
        transcribeWss.handleUpgrade(request, socket, head, (ws) => {
          transcribeWss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  // WebSocket: Real-Time Speech-to-Speech Translation (`gemini-4-live-translate`)
  translateWss.on('connection', async (clientWs: WebSocket, request: http.IncomingMessage) => {
    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch {
          // ignore send errors
        }
      }
    };

    const authorized = await authenticateLiveWs(clientWs, request, options.verifyWorkspaceToken);
    if (!authorized) {
      safeSend({ type: 'error', message: 'Please sign in to use Live Translation.' });
      if (clientWs.readyState === WebSocket.OPEN) clientWs.close(4401, 'Unauthorized');
      return;
    }

    let isClosed = false;
    let sessionPromise: Promise<Awaited<ReturnType<ReturnType<typeof getLiveGeminiClient>['live']['connect']>>> | null = null;

    try {
      const requestUrl = new URL(
        request.url ?? '/ws/live-translate',
        `http://${request.headers.host ?? 'localhost'}`,
      );
      const targetLang = resolveTranslationLanguage(requestUrl.searchParams.get('targetLanguage'));
      const voiceName = resolveLiveVoice(requestUrl.searchParams.get('voiceName') ?? undefined);

      const liveAi = getLiveGeminiClient();
      sessionPromise = liveAi.live.connect({
        model: 'gemini-4-live-translate',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode: targetLang.code,
            echoTargetLanguage: false,
          },
        } as never,
        callbacks: {
          onopen: () => {
            if (!isClosed) {
              safeSend({
                type: 'ready',
                model: 'gemini-4-live-translate',
                targetLanguage: targetLang.code,
                targetLanguageLabel: targetLang.label,
                voiceName,
              });
            }
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              safeSend({ type: 'source_transcript', text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              safeSend({ type: 'translated_transcript', text: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend({ type: 'audio', data: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              safeSend({ type: 'interrupted' });
            }
            if (content?.turnComplete) {
              safeSend({ type: 'turn_complete' });
            }
          },
          onerror: (err: unknown) => {
            safeSend({ type: 'error', message: getSafeErrorMessage(err, 'Live translation stream error.') });
          },
          onclose: () => {
            safeSend({ type: 'closed' });
          },
        },
      });

      clientWs.on('message', async (raw: WebSocket.RawData) => {
        if (isClosed) return;
        try {
          const msg = JSON.parse(raw.toString()) as { type?: string; data?: string };
          if (msg.type === 'audio' && typeof msg.data === 'string' && sessionPromise) {
            const session = await sessionPromise;
            session.sendRealtimeInput({
              audio: {
                data: msg.data,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } else if (msg.type === 'stop' && sessionPromise) {
            const session = await sessionPromise;
            session.close();
          }
        } catch (err) {
          safeSend({ type: 'error', message: getSafeErrorMessage(err, 'Translation input error.') });
        }
      });

      clientWs.on('close', () => {
        isClosed = true;
        void sessionPromise?.then((s) => s.close()).catch(() => undefined);
      });
    } catch (err) {
      safeSend({ type: 'error', message: getSafeErrorMessage(err, 'Unable to start live translation.') });
      if (clientWs.readyState === WebSocket.OPEN) clientWs.close(1011, 'Bridge error');
    }
  });

  // WebSocket: Real-Time Audio Transcription (`gemini-3.5-transcribe-live`)
  transcribeWss.on('connection', async (clientWs: WebSocket, request: http.IncomingMessage) => {
    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch {
          // ignore send errors
        }
      }
    };

    const authorized = await authenticateLiveWs(clientWs, request, options.verifyWorkspaceToken);
    if (!authorized) {
      safeSend({ type: 'error', message: 'Please sign in to use Live Transcription.' });
      if (clientWs.readyState === WebSocket.OPEN) clientWs.close(4401, 'Unauthorized');
      return;
    }

    let isClosed = false;
    let sessionPromise: Promise<Awaited<ReturnType<ReturnType<typeof getLiveGeminiClient>['live']['connect']>>> | null = null;

    try {
      const requestUrl = new URL(
        request.url ?? '/ws/live-transcribe',
        `http://${request.headers.host ?? 'localhost'}`,
      );
      const langParam = requestUrl.searchParams.get('language')?.trim();
      const languageCodes = langParam && langParam !== 'auto' ? [langParam] : [];

      const liveAi = getLiveGeminiClient();
      sessionPromise = liveAi.live.connect({
        model: 'gemini-3.5-transcribe-live',
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: languageCodes.length > 0 ? { languageCodes } : {},
        } as never,
        callbacks: {
          onopen: () => {
            if (!isClosed) {
              safeSend({ type: 'ready', model: 'gemini-3.5-transcribe-live' });
            }
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent as (LiveServerMessage['serverContent'] & {
              interimInputTranscription?: { text?: string };
            }) | undefined;
            if (content?.interimInputTranscription?.text) {
              safeSend({ type: 'interim_transcript', text: content.interimInputTranscription.text });
            }
            if (content?.inputTranscription?.text) {
              safeSend({ type: 'final_transcript', text: content.inputTranscription.text });
            }
          },
          onerror: (err: unknown) => {
            safeSend({ type: 'error', message: getSafeErrorMessage(err, 'Live transcription error.') });
          },
          onclose: () => {
            safeSend({ type: 'closed' });
          },
        },
      });

      clientWs.on('message', async (raw: WebSocket.RawData) => {
        if (isClosed) return;
        try {
          const msg = JSON.parse(raw.toString()) as { type?: string; data?: string };
          if (msg.type === 'audio' && typeof msg.data === 'string' && sessionPromise) {
            const session = await sessionPromise;
            session.sendRealtimeInput({
              audio: {
                data: msg.data,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } else if (msg.type === 'stop' && sessionPromise) {
            const session = await sessionPromise;
            session.close();
          }
        } catch (err) {
          safeSend({ type: 'error', message: getSafeErrorMessage(err, 'Transcription input error.') });
        }
      });

      clientWs.on('close', () => {
        isClosed = true;
        void sessionPromise?.then((s) => s.close()).catch(() => undefined);
      });
    } catch (err) {
      safeSend({ type: 'error', message: getSafeErrorMessage(err, 'Unable to start live transcription.') });
      if (clientWs.readyState === WebSocket.OPEN) clientWs.close(1011, 'Bridge error');
    }
  });
}
