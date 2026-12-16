/**
 * Pure helpers for modern chat response UX:
 * - Automated, zero-latency contextual follow-up question generation
 * - Markdown-to-speech cleaning & sentence chunking (avoids Chromium 15s TTS cutoff)
 * - Clean shareable Q&A formatting
 */

export interface FollowUpInput {
  userPrompt: string;
  assistantText: string;
  specialistName?: string;
  domainLabel?: string;
  priorUserPrompts?: string[];
  toolNames?: string[];
  count?: number;
}

export interface ShareExchangeInput {
  prompt?: string;
  response: string;
  specialistName?: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'about', 'what',
  'when', 'where', 'which', 'would', 'could', 'should', 'have', 'has', 'had',
  'does', 'did', 'are', 'was', 'were', 'been', 'being', 'will', 'your', 'you',
  'our', 'their', 'they', 'them', 'please', 'tell', 'explain', 'give', 'show',
  'make', 'help', 'need', 'want', 'using', 'used', 'sentence', 'short', 'brief',
  'answer', 'single', 'simple', 'words', 'line', 'bullet', 'points', 'just',
  'only', 'very', 'more', 'most', 'some', 'such', 'than', 'then', 'also',
]);

const LEADING_FILLER_RE =
  /^(?:(?:please|can you|could you|would you|help me|i need you to|i want to|in (?:one|a|two|three|brief|short) (?:sentence|sentences|paragraph|word|words|line|lines)[,:]?|briefly|simply|quickly)\s+)+/i;

const QUESTION_PREFIX_RE =
  /^(?:what(?:'s| is| are| does| do)|who(?:'s| is| are)|how (?:do i|to|does|do|can i|can we|should i)|why (?:is|are|does|do)|explain|describe|define|summarize|outline|list|walk me through|tell me about|overview of|details on|compare)\s+/i;

const TRAILING_STYLE_RE =
  /[.?!]\s*(?:answer|reply|respond|write|explain)\s+(?:in|with)\s+(?:a\s+)?(?:single|one|short|brief|concise|two|three)\b.*$/i;

/**
 * Extracts a clean, concise topic label from the user's prompt.
 */
export function extractCoreTopic(rawPrompt: string): string {
  let cleaned = rawPrompt
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  cleaned = cleaned.replace(TRAILING_STYLE_RE, '').trim();
  // Use first sentence if prompt has multiple sentences
  const firstClause = cleaned.split(/(?<=[.?!])\s+/)[0] ?? cleaned;
  cleaned = firstClause;
  for (let i = 0; i < 4; i += 1) {
    const next = cleaned
      .replace(LEADING_FILLER_RE, '')
      .replace(QUESTION_PREFIX_RE, '')
      .trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  cleaned = cleaned
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/[?!.,;:]+$/g, '')
    .trim();

  if (!cleaned) {
    cleaned = firstClause.replace(/[?!.,;:]+$/g, '').trim();
  }

  // Keep concise so follow-up questions read naturally
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length > 7) {
    cleaned = words.slice(0, 7).join(' ');
  }
  return cleaned;
}

/**
 * Extracts clean heading or bold subtopic phrases from a Markdown assistant reply.
 */
export function extractResponseSubtopics(assistantText: string, maxItems = 4): string[] {
  const found: string[] = [];
  const seen = new Set<string>();

  const pushCandidate = (raw: string) => {
    const clean = raw
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[`*_~#]/g, '')
      .replace(/^\d+[.)]\s*/, '')
      .replace(/[:\-–—]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean.length < 3 || clean.length > 48) return;
    if (/^(?:summary|overview|conclusion|introduction|note|notes|tip|tips|next steps?|example|examples|key takeaways?|answer|tldr|tl;dr)$/i.test(clean)) {
      return;
    }
    const norm = clean.toLowerCase();
    if (seen.has(norm)) return;
    seen.add(norm);
    found.push(clean);
  };

  // Markdown headings (## / ### / ####)
  for (const match of assistantText.matchAll(/^#{1,4}\s+(.+)$/gm)) {
    pushCandidate(match[1]);
    if (found.length >= maxItems) return found;
  }

  // Bold lead-in items in lists (e.g. "1. **Get Data**: ..." or "- **Security Groups**: ...")
  for (const match of assistantText.matchAll(/^\s*(?:[-*+]|\d+[.)])\s+\*\*([^*]{3,48})\*\*/gm)) {
    pushCandidate(match[1]);
    if (found.length >= maxItems) return found;
  }

  return found;
}

function detectCodeLanguage(assistantText: string): string | null {
  const m = assistantText.match(/```([a-zA-Z0-9+#_-]{1,18})\b/);
  if (!m) return null;
  const lang = m[1].toLowerCase();
  if (lang === 'txt' || lang === 'text' || lang === 'plaintext') return null;
  return m[1];
}

function normalizeForOverlap(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(tokens);
}

function isTooSimilar(candidate: string, existingTexts: string[]): boolean {
  const cLower = candidate.trim().toLowerCase().replace(/[?!.]+$/, '');
  const cTokens = normalizeForOverlap(candidate);
  for (const ex of existingTexts) {
    const exLower = ex.trim().toLowerCase().replace(/[?!.]+$/, '');
    if (!exLower) continue;
    if (cLower === exLower) return true;
    const exTokens = normalizeForOverlap(ex);
    if (cTokens.size === 0 || exTokens.size === 0) continue;
    let overlap = 0;
    for (const t of cTokens) {
      if (exTokens.has(t)) overlap += 1;
    }
    const jaccard = overlap / (cTokens.size + exTokens.size - overlap);
    if (jaccard >= 0.72) return true;
  }
  return false;
}

function finalizeQuestion(raw: string): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim().replace(/[.!,;:]+$/, '');
  if (!trimmed) return '';
  const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return capitalized.endsWith('?') ? capitalized : `${capitalized}?`;
}

/**
 * Generates 3 contextual, automated follow-up questions tailored to the asked prompt
 * and assistant reply so users can continue the conversation in one click.
 */
export function generateFollowUpQuestions(input: FollowUpInput): string[] {
  const count = Math.max(1, Math.min(5, input.count ?? 3));
  const prompt = (input.userPrompt || '').trim();
  const reply = (input.assistantText || '').trim();
  if (!reply) return [];

  const combined = `${prompt}\n${reply.slice(0, 1200)}`.toLowerCase();
  const topic = extractCoreTopic(prompt);
  const topicLower = topic.toLowerCase();
  const subtopics = extractResponseSubtopics(reply, 4);
  const codeLang = detectCodeLanguage(reply);
  const hasCalculation =
    (input.toolNames ?? []).includes('calculate') ||
    /(?:^|\s)\d+\s*[+\-*/^%]\s*\d+/.test(prompt) ||
    /\b(?:calculate|roi|margin|percentage|interest|budget|cost|revenue|formula|sum|equation)\b/i.test(prompt);

  const isTroubleshoot =
    /\b(?:error|fail|failed|failure|bug|issue|exception|timeout|crash|fix|troubleshoot|debug|broken|not working|500|403|404|401)\b/i.test(
      prompt
    );
  const isCompare = /\b(?:compare|comparison|vs\.?|versus|difference between|better than)\b/i.test(
    prompt
  );
  const isDraft =
    /\b(?:write|draft|compose|email|letter|message|memo|policy|report|proposal|template|resume|cover letter|sop)\b/i.test(
      prompt
    );
  const isHowTo = /\b(?:how to|how do i|how can i|steps to|guide|configure|setup|set up|build|create|implement|deploy|migrate)\b/i.test(
    prompt
  );
  const isPlan = /\b(?:plan|roadmap|checklist|strategy|architecture|workflow|schedule|timeline)\b/i.test(
    prompt
  );

  const isWorkday = /\bworkday\b|\beib\b|\bissg\b|\bbp\b.*workday|\braas\b/i.test(
    `${combined} ${input.specialistName ?? ''}`
  );
  const isSap = /\bsap\b|\bs\/4hana\b|\babap\b|\bbtp\b|\bfiori\b/i.test(
    `${combined} ${input.specialistName ?? ''}`
  );
  const isOracle = /\boracle\b|\bfusion\b|\botbi\b|\bhdl\b|\boic\b/i.test(
    `${combined} ${input.specialistName ?? ''}`
  );
  const isSalesforce = /\bsalesforce\b|\bapex\b|\blwc\b|\bsoql\b|\bflow builder\b/i.test(
    `${combined} ${input.specialistName ?? ''}`
  );
  const isServiceNow = /\bservicenow\b|\bitsm\b|\bcmdb\b|\bhrsd\b|\bintegrationhub\b/i.test(
    `${combined} ${input.specialistName ?? ''}`
  );
  const isDynamics = /\bdynamics 365\b|\bd365\b|\bpower automate\b|\bdataverse\b/i.test(
    `${combined} ${input.specialistName ?? ''}`
  );

  const hasReadableTopic =
    topic.length >= 2 &&
    topic.length <= 52 &&
    !/^\d+(?:\s*[+\-*/^%]\s*\d+)+$/.test(topic);
  const ref = hasReadableTopic ? topic : 'this topic';

  const candidates: string[] = [];

  // 1. Calculation / math prompts
  if (hasCalculation && !isWorkday && !isSap && !isSalesforce) {
    if (hasReadableTopic && !/^\d/.test(topic)) {
      candidates.push(`Can you break down the calculation steps for ${ref}?`);
      candidates.push(`How does the result change with different input assumptions?`);
      candidates.push(`Can you put a quick comparison table together for best, base, and worst cases?`);
    } else {
      candidates.push('Can you walk through the calculation step by step?');
      candidates.push('How would the result change with a percentage increase or discount?');
      candidates.push('Can you solve a related example using the same formula?');
    }
  }

  // 2. Code / programming replies
  if (codeLang || /```[\s\S]*?```/.test(reply)) {
    const langLabel = codeLang ? `${codeLang} ` : '';
    candidates.push(`Can you add edge-case handling and unit tests for this ${langLabel}code?`);
    candidates.push(`How can this ${langLabel}implementation be simplified or optimized for performance?`);
    candidates.push(`Can you walk through how this ${langLabel}solution works line by line?`);
  }

  // 3. Troubleshooting / error resolution
  if (isTroubleshoot) {
    const rawIssue = ref
      .replace(
        /^(?:troubleshoot(?:ing)?|debug(?:ging)?|fix(?:ing)?|resolv(?:e|ing)|investigat(?:e|ing)|diagnos(?:e|ing))\s+/i,
        ''
      )
      .trim();
    // Lowercase a capitalized non-acronym leading word so prompts read naturally
    const issueRef = rawIssue
      ? rawIssue.replace(/^([A-Z])(?=[a-z])/, (_, ch: string) => ch.toLowerCase())
      : 'this issue';
    const preventRef =
      issueRef.replace(/^(?:recurring|repeated|intermittent)\s+/i, '').trim() || issueRef;
    candidates.push(`Can you share a step-by-step diagnostic checklist to resolve ${issueRef}?`);
    candidates.push(`What monitoring or preventive controls stop ${preventRef} from recurring?`);
    candidates.push(`Can you draft a short incident summary and root-cause update for stakeholders?`);
  }

  // 4. Enterprise platform-specific follow-ups (high value for OmniAgent users)
  if (isWorkday) {
    if (/\beib\b/i.test(combined)) {
      candidates.push('How do I create and schedule a Workday EIB step by step?');
      candidates.push('What security groups and domain permissions does a Workday EIB require?');
      candidates.push('How does Workday EIB compare with Core Connectors and Workday Studio?');
    } else if (/\bstudio\b/i.test(combined)) {
      candidates.push('When should I choose Workday Studio instead of EIB or Core Connectors?');
      candidates.push('What are the best practices for error handling and logging in Workday Studio?');
      candidates.push('How do I migrate and test a Workday Studio assembly across tenants?');
    } else {
      candidates.push(`What Workday security groups and permissions apply to ${ref}?`);
      candidates.push(`How do I configure and test ${ref} step by step?`);
      candidates.push(`What are the most common pitfalls or audit checks for ${ref} in Workday?`);
    }
  } else if (isSap) {
    candidates.push(`What are the step-by-step configuration or transaction steps for ${ref} in SAP?`);
    candidates.push(`Which SAP roles, authorizations, or transport checks are needed for ${ref}?`);
    candidates.push(`What common errors should I watch for when deploying ${ref} in SAP?`);
  } else if (isOracle) {
    candidates.push(`What are the required roles and security privileges for ${ref} in Oracle Fusion?`);
    candidates.push(`How do I configure and validate ${ref} step by step?`);
    candidates.push(`What best practices prevent performance or integration issues with ${ref}?`);
  } else if (isSalesforce) {
    candidates.push(`What permissions, governor limits, or security rules apply to ${ref} in Salesforce?`);
    candidates.push(`Can you outline a step-by-step build and sandbox test plan for ${ref}?`);
    candidates.push(`How do declarative Flow options compare with Apex for handling ${ref}?`);
  } else if (isServiceNow) {
    candidates.push(`How do I configure roles, ACLs, and testing for ${ref} in ServiceNow?`);
    candidates.push(`Can you map out a workflow or Flow Designer automation for ${ref}?`);
    candidates.push(`What upgrade-safe best practices should I follow for ${ref}?`);
  } else if (isDynamics) {
    candidates.push(`Which security roles and Dataverse settings are needed for ${ref}?`);
    candidates.push(`How do I set up and automate ${ref} in Dynamics 365?`);
    candidates.push(`What integration or licensing considerations apply to ${ref}?`);
  }

  // 5. Intent-based tailored questions
  if (isDraft) {
    candidates.push(`Can you make this draft more concise and executive-ready?`);
    candidates.push(`Can you rewrite this in a warmer, more conversational tone?`);
    candidates.push(`Can you add clear next steps, owners, and a summary checklist?`);
  }

  if (isCompare) {
    candidates.push(`Can you turn this comparison into a decision matrix with pros, cons, and best-fit use cases?`);
    candidates.push(`Which option is recommended for a small team vs. a large enterprise?`);
    candidates.push(`What hidden costs or migration risks should I evaluate before choosing?`);
  }

  if (isHowTo) {
    candidates.push(`What are the most common mistakes to avoid when doing ${ref}?`);
    candidates.push(`Can you turn these steps into a concise verification checklist?`);
    candidates.push(`Can you share a realistic end-to-end example of ${ref}?`);
  }

  if (isPlan) {
    candidates.push(`Can you break ${ref} into concrete milestones with risks and dependencies?`);
    candidates.push(`What metrics or KPIs should track whether ${ref} succeeds?`);
    candidates.push(`Can you draft a brief executive summary of ${ref} for leadership review?`);
  }

  // 6. Extracted subtopic deep-dives straight from the AI response
  for (const sub of subtopics) {
    if (sub.toLowerCase() === topicLower) continue;
    candidates.push(`Can you explain "${sub}" in more detail with a practical example?`);
  }

  // 7. Crisp general fallbacks grounded in the actual prompt topic
  candidates.push(`Can you give a practical real-world example of ${ref}?`);
  candidates.push(`What are the step-by-step best practices to get started with ${ref}?`);
  candidates.push(`What common mistakes or limitations should I know about ${ref}?`);
  candidates.push(`Can you summarize the key takeaways into a quick 5-point checklist?`);

  const avoidList = [prompt, ...(input.priorUserPrompts ?? [])];
  const selected: string[] = [];

  for (const raw of candidates) {
    const q = finalizeQuestion(raw);
    if (!q || q.length > 120) continue;
    if (isTooSimilar(q, avoidList) || isTooSimilar(q, selected)) continue;
    selected.push(q);
    if (selected.length >= count) break;
  }

  return selected;
}

/**
 * Strips Markdown formatting so browser text-to-speech reads smooth, natural prose.
 */
export function stripMarkdownForSpeech(markdown: string): string {
  if (!markdown) return '';
  return markdown
    // Replace fenced code blocks with a brief spoken marker
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    // Remove table separator lines (| --- | :---: |)
    .replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/gm, ' ')
    // Replace pipe delimiters inside markdown tables with pauses
    .replace(/\|/g, ', ')
    // Images -> alt text
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    // Links -> visible label
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Remove inline reference tags like [kb_wd_int#c2]
    .replace(/\[[a-z0-9_#-]{3,}\]/gi, '')
    // Headings & blockquotes & horizontal rules
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}(?:[-*_]\s?){3,}$/gm, ' ')
    // Bullet markers
    .replace(/^\s*[-*+]\s+/gm, '')
    // Inline code, bold, italic, strikethrough
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/(^|\s)_([^_]+)_(\s|$|[.,!?;:])/g, '$1$2$3')
    .replace(/~~([^~]+)~~/g, '$1')
    // Strip any raw HTML tags
    .replace(/<[^>]+>/g, ' ')
    // Replace line breaks with gentle pauses if punctuation is missing
    .replace(/([^\n.!?:;,])\n+/g, '$1. ')
    .replace(/\n+/g, ' ')
    // Collapse repeated whitespace and stray punctuation
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/,\s*,+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits spoken text into natural sentence-bounded chunks so browsers like Chrome
 * do not stall or cut off long read-aloud utterances mid-paragraph.
 */
export function chunkSpeechText(plainText: string, maxChunkLength = 240): string[] {
  const cleaned = plainText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChunkLength) return [cleaned];

  const sentences = cleaned.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (!sentence) continue;
    if (sentence.length > maxChunkLength) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      // Split overly long sentence on commas or spaces
      const words = sentence.split(/\s+/);
      let part = '';
      for (const word of words) {
        if (part && part.length + 1 + word.length > maxChunkLength) {
          chunks.push(part);
          part = word;
        } else {
          part = part ? `${part} ${word}` : word;
        }
      }
      if (part) chunks.push(part);
      continue;
    }

    if (current && current.length + 1 + sentence.length > maxChunkLength) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

/**
 * Formats a user prompt + assistant reply cleanly for Web Share or clipboard sharing.
 */
export function formatShareableExchange(input: ShareExchangeInput): string {
  const parts: string[] = ['OMNI AGENT 2.0'];
  if (input.specialistName) {
    parts[0] = `OMNI AGENT 2.0 · ${input.specialistName}`;
  }
  const trimmedPrompt = input.prompt?.trim();
  if (trimmedPrompt) {
    parts.push('', `Prompt:\n${trimmedPrompt}`);
  }
  parts.push('', `Response:\n${input.response.trim()}`);
  return parts.join('\n');
}

export interface AssistantHeaderMetadataInput {
  specialistName?: string;
  modelId?: string;
  readTimeLabel?: string;
  timeLabel?: string;
  isStreaming?: boolean;
  statusMessage?: string;
}

export interface AssistantHeaderMetadata {
  primaryName: string;
  modelLabel: string | null;
  rightMetaText: string;
  streamingLabel: string;
}

/**
 * Formats an allowed internal model identifier into a concise, human-readable label.
 */
export function formatAiModelDisplayName(modelId?: string): string | null {
  const cleaned = (modelId ?? '').trim().toLowerCase();
  if (!cleaned) return null;
  if (cleaned === 'gemini-4-hydrogen') return 'Gemini 4';
  if (cleaned === 'gemini-3.5-flash-lite') return 'Flash Lite';
  return cleaned
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Builds clean, unboxed display strings for the modern assistant response header.
 */
export function buildAssistantHeaderSummary(
  input: AssistantHeaderMetadataInput
): AssistantHeaderMetadata {
  const specialist = (input.specialistName ?? '').trim();
  const primaryName = specialist || 'Omni Agent';
  const modelLabel = formatAiModelDisplayName(input.modelId);

  const rightParts: string[] = [];
  const timeLabel = (input.timeLabel ?? '').trim();
  const readTimeLabel = (input.readTimeLabel ?? '').trim();
  if (timeLabel) rightParts.push(timeLabel);
  if (readTimeLabel) rightParts.push(readTimeLabel);

  const rawStatus = (input.statusMessage ?? '').trim();
  const streamingLabel = rawStatus || 'Generating';

  return {
    primaryName,
    modelLabel,
    rightMetaText: rightParts.join(' · '),
    streamingLabel,
  };
}

