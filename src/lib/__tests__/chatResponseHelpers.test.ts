import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssistantHeaderSummary,
  chunkSpeechText,
  extractCoreTopic,
  extractResponseSubtopics,
  formatAiModelDisplayName,
  formatShareableExchange,
  generateFollowUpQuestions,
  stripMarkdownForSpeech,
} from '../chatResponseHelpers';

test('extractCoreTopic strips filler phrases and style instructions cleanly', () => {
  assert.equal(
    extractCoreTopic('Please explain in one sentence what is Workday EIB?'),
    'Workday EIB'
  );
  assert.equal(
    extractCoreTopic('Can you tell me about SAP BTP governance? Answer with a single short sentence.'),
    'SAP BTP governance'
  );
  assert.equal(
    extractCoreTopic('How do I troubleshoot OAuth token refresh errors?'),
    'troubleshoot OAuth token refresh errors'
  );
});

test('extractResponseSubtopics picks headings and bold list terms while skipping generic titles', () => {
  const md = `
### Overview
Intro text.
### Security Groups
Details here.
1. **Get Data**: Select report source.
2. **Transform**: Map XML fields.
`;
  const subs = extractResponseSubtopics(md);
  assert.deepEqual(subs, ['Security Groups', 'Get Data', 'Transform']);
});

test('generateFollowUpQuestions produces 3 contextual, unique questions tailored to domain and intent', () => {
  const wd = generateFollowUpQuestions({
    userPrompt: 'In one sentence, what is Workday EIB?',
    assistantText: 'Workday EIB is a template-driven integration tool for inbound and outbound data.',
    specialistName: 'Workday Integrations Agent',
  });
  assert.equal(wd.length, 3);
  assert.ok(wd.every((q) => q.endsWith('?')));
  assert.ok(wd.some((q) => /eib/i.test(q)));

  const code = generateFollowUpQuestions({
    userPrompt: 'Write a TypeScript debounce function',
    assistantText: '```ts\nexport function debounce(fn: Function, ms: number) {}\n```',
  });
  assert.equal(code.length, 3);
  assert.ok(code.some((q) => /test|edge|optimiz|line by line/i.test(q)));

  const math = generateFollowUpQuestions({
    userPrompt: 'What is 2 + 2?',
    assistantText: 'The sum of 2 plus 2 is 4.',
    toolNames: ['calculate'],
  });
  assert.equal(math.length, 3);
  assert.ok(math.some((q) => /step|formula|percentage/i.test(q)));
});

test('generateFollowUpQuestions deduplicates against previously asked prompts', () => {
  const firstBatch = generateFollowUpQuestions({
    userPrompt: 'What is Workday EIB?',
    assistantText: 'Workday EIB handles bulk imports and exports.',
  });
  const secondBatch = generateFollowUpQuestions({
    userPrompt: 'What is Workday EIB?',
    assistantText: 'Workday EIB handles bulk imports and exports.',
    priorUserPrompts: [firstBatch[0]],
  });
  assert.equal(secondBatch.length, 3);
  assert.ok(!secondBatch.includes(firstBatch[0]));
});

test('stripMarkdownForSpeech removes markdown syntax cleanly for natural TTS', () => {
  const md = `### Summary\n**Workday EIB** handles [bulk imports](https://example.com) cleanly [kb_wd_int#c2].\n\n\`\`\`xml\n<root />\n\`\`\`\n- Step *one* complete`;
  const spoken = stripMarkdownForSpeech(md);
  assert.ok(!spoken.includes('###'));
  assert.ok(!spoken.includes('**'));
  assert.ok(!spoken.includes('https://example.com'));
  assert.ok(!spoken.includes('[kb_wd_int#c2]'));
  assert.ok(spoken.includes('Workday EIB handles bulk imports cleanly'));
  assert.ok(spoken.includes('Code snippet omitted.'));
  assert.ok(spoken.includes('Step one complete'));
});

test('chunkSpeechText keeps chunks within maxChunkLength on sentence boundaries', () => {
  const text =
    'First sentence explains the core workflow clearly. Second sentence covers security checks and role permissions. Third sentence provides monitoring guidance and automated retry recommendations for teams.';
  const chunks = chunkSpeechText(text, 110);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.length <= 110));
});

test('formatShareableExchange creates a clean shareable transcript', () => {
  const out = formatShareableExchange({
    prompt: 'What is Workday EIB?',
    response: 'It is a template-driven integration tool.',
    specialistName: 'Workday Integrations Agent',
  });
  assert.ok(out.includes('OMNI AGENT 2.0 · Workday Integrations Agent'));
  assert.ok(out.includes('Prompt:\nWhat is Workday EIB?'));
  assert.ok(out.includes('Response:\nIt is a template-driven integration tool.'));
});

test('formatAiModelDisplayName formats active model IDs cleanly without inventing versions', () => {
  assert.equal(formatAiModelDisplayName('gemini-4-hydrogen'), 'Gemini 4');
  assert.equal(formatAiModelDisplayName('gemini-3.5-flash-lite'), 'Flash Lite');
  assert.equal(formatAiModelDisplayName(''), null);
  assert.equal(formatAiModelDisplayName(undefined), null);
});

test('buildAssistantHeaderSummary formats clean unboxed metadata and specialist attribution', () => {
  const summary = buildAssistantHeaderSummary({
    specialistName: 'Finance Intelligence Agent',
    modelId: 'gemini-4-hydrogen',
    timeLabel: '10:38 AM',
    readTimeLabel: '< 1 min read',
  });
  assert.equal(summary.primaryName, 'Finance Intelligence Agent');
  assert.equal(summary.modelLabel, 'Gemini 4');
  assert.equal(summary.rightMetaText, '10:38 AM · < 1 min read');

  const fallbackSummary = buildAssistantHeaderSummary({
    readTimeLabel: '2 min read',
    isStreaming: true,
  });
  assert.equal(fallbackSummary.primaryName, 'Omni Agent');
  assert.equal(fallbackSummary.modelLabel, null);
  assert.equal(fallbackSummary.rightMetaText, '2 min read');
  assert.equal(fallbackSummary.streamingLabel, 'Generating');
});

