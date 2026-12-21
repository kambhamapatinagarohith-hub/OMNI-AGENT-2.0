// src/db/users.ts
import { desc, eq, and } from 'drizzle-orm';
import { db } from './index.ts';
import {
  aiMessages,
  aiSessions,
  documentAnalyses,
  scenes3d,
  transcripts,
  translations,
  users,
} from './schema.ts';

function sanitizeDbError(context: string, error: unknown): Error {
  console.error(`Database error (${context}):`, error);
  return new Error('Database query failed. Please try again later.', { cause: error });
}

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email, displayName: displayName ?? null })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, ...(displayName ? { displayName } : {}) },
      })
      .returning();
    return result[0];
  } catch (error) {
    throw sanitizeDbError('getOrCreateUser', error);
  }
}

export async function saveTranscript(
  uid: string,
  email: string,
  data: {
    title: string;
    mode: 'live' | 'file';
    sourceName?: string;
    language?: string;
    text: string;
  },
) {
  try {
    const user = await getOrCreateUser(uid, email);
    const [row] = await db
      .insert(transcripts)
      .values({
        userId: user.id,
        title: data.title.slice(0, 160),
        mode: data.mode,
        sourceName: data.sourceName?.slice(0, 160) ?? null,
        language: data.language?.slice(0, 32) ?? null,
        text: data.text.slice(0, 120_000),
      })
      .returning();
    return row;
  } catch (error) {
    throw sanitizeDbError('saveTranscript', error);
  }
}

export async function listTranscriptsForUid(uid: string) {
  try {
    return await db
      .select({
        id: transcripts.id,
        title: transcripts.title,
        mode: transcripts.mode,
        sourceName: transcripts.sourceName,
        language: transcripts.language,
        text: transcripts.text,
        createdAt: transcripts.createdAt,
      })
      .from(transcripts)
      .innerJoin(users, eq(transcripts.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(transcripts.createdAt))
      .limit(50);
  } catch (error) {
    throw sanitizeDbError('listTranscriptsForUid', error);
  }
}

export async function saveTranslation(
  uid: string,
  email: string,
  data: {
    targetLanguage: string;
    voiceName: string;
    sourceText: string;
    translatedText: string;
  },
) {
  try {
    const user = await getOrCreateUser(uid, email);
    const [row] = await db
      .insert(translations)
      .values({
        userId: user.id,
        targetLanguage: data.targetLanguage.slice(0, 32),
        voiceName: data.voiceName.slice(0, 32),
        sourceText: data.sourceText.slice(0, 40_000),
        translatedText: data.translatedText.slice(0, 40_000),
      })
      .returning();
    return row;
  } catch (error) {
    throw sanitizeDbError('saveTranslation', error);
  }
}

export async function listTranslationsForUid(uid: string) {
  try {
    return await db
      .select({
        id: translations.id,
        targetLanguage: translations.targetLanguage,
        voiceName: translations.voiceName,
        sourceText: translations.sourceText,
        translatedText: translations.translatedText,
        createdAt: translations.createdAt,
      })
      .from(translations)
      .innerJoin(users, eq(translations.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(translations.createdAt))
      .limit(50);
  } catch (error) {
    throw sanitizeDbError('listTranslationsForUid', error);
  }
}

export async function saveDocumentAnalysis(
  uid: string,
  email: string,
  data: {
    fileName: string;
    mimeType: string;
    prompt: string;
    summary: string;
    keyPoints?: string[];
  },
) {
  try {
    const user = await getOrCreateUser(uid, email);
    const [row] = await db
      .insert(documentAnalyses)
      .values({
        userId: user.id,
        fileName: data.fileName.slice(0, 200),
        mimeType: data.mimeType.slice(0, 120),
        prompt: data.prompt.slice(0, 4000),
        summary: data.summary.slice(0, 100_000),
        keyPoints: (data.keyPoints ?? []).slice(0, 20),
      })
      .returning();
    return row;
  } catch (error) {
    throw sanitizeDbError('saveDocumentAnalysis', error);
  }
}

export async function listDocumentAnalysesForUid(uid: string) {
  try {
    return await db
      .select({
        id: documentAnalyses.id,
        fileName: documentAnalyses.fileName,
        mimeType: documentAnalyses.mimeType,
        prompt: documentAnalyses.prompt,
        summary: documentAnalyses.summary,
        keyPoints: documentAnalyses.keyPoints,
        createdAt: documentAnalyses.createdAt,
      })
      .from(documentAnalyses)
      .innerJoin(users, eq(documentAnalyses.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(documentAnalyses.createdAt))
      .limit(50);
  } catch (error) {
    throw sanitizeDbError('listDocumentAnalysesForUid', error);
  }
}

export async function saveScene3dPreset(
  uid: string,
  email: string,
  data: {
    name: string;
    modelPreset: string;
    environmentPreset: string;
    config: {
      wireframe?: boolean;
      autoRotate?: boolean;
      exposure?: number;
      accentColor?: string;
      cameraPosition?: [number, number, number];
    };
  },
) {
  try {
    const user = await getOrCreateUser(uid, email);
    const [row] = await db
      .insert(scenes3d)
      .values({
        userId: user.id,
        name: data.name.slice(0, 120),
        modelPreset: data.modelPreset.slice(0, 48),
        environmentPreset: data.environmentPreset.slice(0, 48),
        config: data.config,
      })
      .returning();
    return row;
  } catch (error) {
    throw sanitizeDbError('saveScene3dPreset', error);
  }
}

export async function listScenes3dForUid(uid: string) {
  try {
    return await db
      .select({
        id: scenes3d.id,
        name: scenes3d.name,
        modelPreset: scenes3d.modelPreset,
        environmentPreset: scenes3d.environmentPreset,
        config: scenes3d.config,
        createdAt: scenes3d.createdAt,
      })
      .from(scenes3d)
      .innerJoin(users, eq(scenes3d.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(scenes3d.createdAt))
      .limit(50);
  } catch (error) {
    throw sanitizeDbError('listScenes3dForUid', error);
  }
}

export async function deleteScene3dForUid(uid: string, sceneId: number) {
  try {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid)).limit(1);
    if (!user) return false;
    const deleted = await db
      .delete(scenes3d)
      .where(and(eq(scenes3d.id, sceneId), eq(scenes3d.userId, user.id)))
      .returning({ id: scenes3d.id });
    return deleted.length > 0;
  } catch (error) {
    throw sanitizeDbError('deleteScene3dForUid', error);
  }
}

export async function upsertAiSessionWithMessage(
  uid: string,
  email: string,
  data: {
    externalId: string;
    title: string;
    modelId: string;
    roleId: string;
    userText: string;
    assistantText: string;
  },
) {
  try {
    const user = await getOrCreateUser(uid, email);
    const [session] = await db
      .insert(aiSessions)
      .values({
        userId: user.id,
        externalId: data.externalId.slice(0, 128),
        title: data.title.slice(0, 160),
        modelId: data.modelId.slice(0, 64),
        roleId: data.roleId.slice(0, 64),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: aiSessions.externalId,
        set: {
          title: data.title.slice(0, 160),
          modelId: data.modelId.slice(0, 64),
          roleId: data.roleId.slice(0, 64),
          updatedAt: new Date(),
        },
      })
      .returning();

    if (session && session.userId === user.id) {
      await db.insert(aiMessages).values([
        {
          sessionId: session.id,
          role: 'user',
          content: data.userText.slice(0, 60_000),
          modelId: data.modelId.slice(0, 64),
        },
        {
          sessionId: session.id,
          role: 'assistant',
          content: data.assistantText.slice(0, 100_000),
          modelId: data.modelId.slice(0, 64),
        },
      ]);
    }
    return session;
  } catch (error) {
    throw sanitizeDbError('upsertAiSessionWithMessage', error);
  }
}

export async function listAiSessionsForUid(uid: string) {
  try {
    return await db
      .select({
        id: aiSessions.id,
        externalId: aiSessions.externalId,
        title: aiSessions.title,
        modelId: aiSessions.modelId,
        roleId: aiSessions.roleId,
        updatedAt: aiSessions.updatedAt,
        createdAt: aiSessions.createdAt,
      })
      .from(aiSessions)
      .innerJoin(users, eq(aiSessions.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(aiSessions.updatedAt))
      .limit(50);
  } catch (error) {
    throw sanitizeDbError('listAiSessionsForUid', error);
  }
}
