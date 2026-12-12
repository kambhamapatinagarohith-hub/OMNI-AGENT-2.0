import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignSessionProject,
  createEmptySession,
  createProject,
  deleteProject,
  deleteSession,
  deriveChatTitle,
  getRecentActivity,
  partitionSessions,
  searchSessions,
  toggleSessionPin,
  upsertSessionMessages,
} from '../sessions';
import type { ChatMessage } from '../../types/chat';

function makeUserMessage(text: string): ChatMessage {
  return {
    id: 'msg_1',
    role: 'user',
    text,
    createdAt: '2026-12-01T00:00:00.000Z',
  };
}

test('deriveChatTitle trims and truncates long first user messages', () => {
  assert.equal(deriveChatTitle([]), 'New Chat');
  assert.equal(deriveChatTitle([makeUserMessage('  Plan Q4 roadmap  ')]), 'Plan Q4 roadmap');
  const longText = 'A'.repeat(60);
  const derived = deriveChatTitle([makeUserMessage(longText)]);
  assert.equal(derived.length <= 48, true);
  assert.equal(derived.endsWith('...'), true);
});

test('upsertSessionMessages updates existing session and partitions pinned vs recent chats', () => {
  const s1 = createEmptySession();
  const s2 = createEmptySession();

  let sessions = [s1, s2];
  sessions = upsertSessionMessages(sessions, s1.id, [makeUserMessage('First chat')]);
  sessions = upsertSessionMessages(sessions, s2.id, [makeUserMessage('Second chat')]);
  sessions = toggleSessionPin(sessions, s1.id);

  const { pinnedChats, recentChats } = partitionSessions(sessions);
  assert.equal(pinnedChats.length, 1);
  assert.equal(pinnedChats[0]?.id, s1.id);
  assert.equal(pinnedChats[0]?.title, 'First chat');

  assert.equal(recentChats.length, 1);
  assert.equal(recentChats[0]?.id, s2.id);
  assert.equal(recentChats[0]?.title, 'Second chat');
});

test('projects can be created, assigned to sessions, and deleted cleanly', () => {
  const { projects: afterCreate, project } = createProject([], 'Website Redesign');
  assert.ok(project);
  assert.equal(afterCreate.length, 1);

  const emptyRejected = createProject(afterCreate, '   ');
  assert.equal(emptyRejected.project, null);
  assert.equal(emptyRejected.projects.length, 1);

  const s1 = createEmptySession();
  let sessions = upsertSessionMessages([s1], s1.id, [makeUserMessage('Design audit')]);
  sessions = assignSessionProject(sessions, s1.id, project.id);
  assert.equal(sessions[0]?.projectId, project.id);

  const afterDeleteProject = deleteProject(afterCreate, sessions, project.id);
  assert.equal(afterDeleteProject.projects.length, 0);
  assert.equal(afterDeleteProject.sessions[0]?.projectId, null);

  const afterDeleteSession = deleteSession(afterDeleteProject.sessions, s1.id);
  assert.equal(afterDeleteSession.length, 0);
});

test('searchSessions and getRecentActivity find matching chats and recent turns', () => {
  const s1 = createEmptySession();
  const s2 = createEmptySession();

  let sessions = [s1, s2];
  sessions = upsertSessionMessages(sessions, s1.id, [
    makeUserMessage('Calculate compound interest for $5,000'),
    {
      id: 'msg_2',
      role: 'assistant',
      text: 'Result is $6,381.41.',
      createdAt: '2026-12-01T00:01:00.000Z',
      toolCalls: [
        {
          id: 'tc_1',
          name: 'calculate',
          args: { expression: '5000 * 1.05^5' },
          result: { value: 6381.41 },
          ok: true,
        },
      ],
    },
  ]);
  sessions = upsertSessionMessages(sessions, s2.id, [
    makeUserMessage('Write a TypeScript debounce function'),
  ]);

  const matches = searchSessions(sessions, 'compound');
  assert.equal(matches.length, 1);
  assert.equal(matches[0]?.session.id, s1.id);

  const activity = getRecentActivity(sessions);
  assert.equal(activity.length, 2);
  const calcTurn = activity.find((a) => a.sessionId === s1.id);
  assert.deepEqual(calcTurn?.toolNames, ['calculate']);
});
