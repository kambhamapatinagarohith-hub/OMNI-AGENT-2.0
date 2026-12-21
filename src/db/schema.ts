// src/db/schema.ts
import { relations } from 'drizzle-orm';
import {
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiSessions = pgTable('ai_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  externalId: text('external_id').notNull().unique(),
  title: text('title').notNull(),
  modelId: text('model_id').notNull().default('gemini-helium'),
  roleId: text('role_id').notNull().default('general'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiMessages = pgTable('ai_messages', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => aiSessions.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(),
  content: text('content').notNull(),
  modelId: text('model_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const transcripts = pgTable('transcripts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  mode: text('mode').notNull(), // 'live' | 'file'
  sourceName: text('source_name'),
  language: text('language'),
  text: text('text').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const translations = pgTable('translations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  targetLanguage: text('target_language').notNull(),
  voiceName: text('voice_name').notNull(),
  sourceText: text('source_text').notNull(),
  translatedText: text('translated_text').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const documentAnalyses = pgTable('document_analyses', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  prompt: text('prompt').notNull(),
  summary: text('summary').notNull(),
  keyPoints: jsonb('key_points').$type<string[]>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const scenes3d = pgTable('scenes_3d', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  modelPreset: text('model_preset').notNull(),
  environmentPreset: text('environment_preset').notNull(),
  config: jsonb('config').$type<{
    wireframe?: boolean;
    autoRotate?: boolean;
    exposure?: number;
    accentColor?: string;
    cameraPosition?: [number, number, number];
  }>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  aiSessions: many(aiSessions),
  transcripts: many(transcripts),
  translations: many(translations),
  documentAnalyses: many(documentAnalyses),
  scenes3d: many(scenes3d),
}));

export const aiSessionsRelations = relations(aiSessions, ({ one, many }) => ({
  owner: one(users, {
    fields: [aiSessions.userId],
    references: [users.id],
  }),
  messages: many(aiMessages),
}));

export const aiMessagesRelations = relations(aiMessages, ({ one }) => ({
  session: one(aiSessions, {
    fields: [aiMessages.sessionId],
    references: [aiSessions.id],
  }),
}));
