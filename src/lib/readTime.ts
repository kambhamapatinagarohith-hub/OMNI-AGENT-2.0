export interface ReadTimeEstimate {
  words: number;
  minutes: number;
  seconds: number;
  label: string;
}

const DEFAULT_WPM = 200;

/**
 * Counts readable words after stripping common Markdown syntax and URLs so
 * formatting symbols do not inflate reading-time estimates.
 */
export function countReadableWords(rawText: string): number {
  if (!rawText || typeof rawText !== 'string') return 0;

  const normalized = rawText
    // Replace Markdown links [label](url) with just label
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Strip code fence markers while keeping code body readable
    .replace(/```[^\n]*\n?/g, ' ')
    // Strip inline formatting characters
    .replace(/[#*_~`>|]+/g, ' ')
    .trim();

  if (!normalized) return 0;
  const tokens = normalized.split(/\s+/).filter((token) => /[a-zA-Z0-9\p{L}\p{N}]/u.test(token));
  return tokens.length;
}

/**
 * Estimates human reading time at ~200 words per minute by default.
 */
export function estimateReadTime(
  rawText: string,
  wordsPerMinute: number = DEFAULT_WPM
): ReadTimeEstimate {
  const safeWpm = Number.isFinite(wordsPerMinute) && wordsPerMinute > 0 ? wordsPerMinute : DEFAULT_WPM;
  const words = countReadableWords(rawText);
  if (words === 0) {
    return { words: 0, minutes: 0, seconds: 0, label: '' };
  }

  const seconds = Math.max(1, Math.round((words / safeWpm) * 60));
  if (seconds < 30) {
    return { words, minutes: 0, seconds, label: '< 1 min read' };
  }

  const minutes = Math.max(1, Math.round(words / safeWpm));
  return {
    words,
    minutes,
    seconds,
    label: `${minutes} min read`,
  };
}
