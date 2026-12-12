export function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const cause = (err as Error & { cause?: unknown }).cause;
    if (cause instanceof Error && cause.message && err.message === 'fetch failed') {
      return `${err.message}: ${cause.message}`;
    }
    return err.message;
  }
  if (err && typeof err === 'object') {
    const candidate = err as { message?: unknown; error?: unknown };
    if (candidate.error instanceof Error) return candidate.error.message;
    if (typeof candidate.message === 'string' && candidate.message.trim()) {
      return candidate.message;
    }
  }
  return 'An unexpected error occurred while processing your request.';
}

export function parseNestedErrorPayload(raw: string): { code?: number; message: string } {
  let current = raw.trim();
  let code: number | undefined;

  for (let depth = 0; depth < 4; depth++) {
    const jsonStart = current.indexOf('{');
    if (jsonStart < 0) break;
    try {
      const parsed = JSON.parse(current.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
        message?: string;
      };
      if (typeof parsed.error?.code === 'number') {
        code = parsed.error.code;
      }
      const nextMsg =
        typeof parsed.error?.message === 'string'
          ? parsed.error.message.trim()
          : typeof parsed.message === 'string'
            ? parsed.message.trim()
            : '';
      if (!nextMsg) break;
      current = nextMsg;
      if (!current.includes('{')) break;
    } catch {
      break;
    }
  }

  const meaningfulLine = current
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0 && line !== '{' && line !== '}');

  return {
    code,
    message: meaningfulLine || 'The AI service is temporarily busy. Please try again in a moment.',
  };
}

function redactInlineSecrets(input: string): string {
  return input
    .replace(/\bAIza[0-9A-Za-z\-_]{10,}\b/g, '[REDACTED_KEY]')
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*\b/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/\bsk-[A-Za-z0-9]{10,}\b/g, '[REDACTED_KEY]');
}

export function extractHttpStatusCode(err: unknown): number | undefined {
  if (err && typeof err === 'object') {
    const anyErr = err as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } };
    for (const candidate of [anyErr.status, anyErr.statusCode, anyErr.response?.status]) {
      if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 400 && candidate < 600) {
        return Math.round(candidate);
      }
    }
  }
  const rawMessage = extractErrorMessage(err);
  const parsed = parseNestedErrorPayload(rawMessage);
  if (typeof parsed.code === 'number' && parsed.code >= 400 && parsed.code < 600) {
    return parsed.code;
  }
  const codeMatch = rawMessage.match(/\b(400|401|403|404|408|413|429|500|502|503|504|529)\b/);
  if (codeMatch) {
    return Number.parseInt(codeMatch[1], 10);
  }
  return undefined;
}

export function isHardBillingQuotaError(err: unknown): boolean {
  const lower = extractErrorMessage(err).toLowerCase();
  return (
    (lower.includes('exceeded your current quota') || lower.includes('quota exceeded')) &&
    (lower.includes('plan and billing') || lower.includes('limit: 0') || lower.includes('free_tier'))
  );
}

export function formatGeminiError(err: unknown): { httpCode: number; message: string } {
  const rawMessage = redactInlineSecrets(extractErrorMessage(err));
  const status = extractHttpStatusCode(err);
  const parsed = parseNestedErrorPayload(rawMessage);
  const parsedMessage = redactInlineSecrets(parsed.message);

  const httpCode = status && status >= 400 && status < 600 ? status : 500;

  if (httpCode === 429) {
    return {
      httpCode: 429,
      message:
        'Rate limit reached for the Gemini API free tier. Wait a few seconds and retry, or select a billing-enabled key in Settings > Secrets.',
    };
  }
  if (httpCode === 401 || httpCode === 403 || httpCode === 400 || httpCode === 404) {
    return {
      httpCode,
      message: `Gemini API authentication or request error: ${parsedMessage} Check your API key in Settings > Secrets if needed.`,
    };
  }
  if (httpCode === 503 || httpCode === 504) {
    return {
      httpCode,
      message:
        parsedMessage.toLowerCase().includes('high demand') ||
        parsedMessage.toLowerCase().includes('unavailable')
          ? `${parsedMessage} Please try again in a few seconds.`
          : parsedMessage,
    };
  }
  return { httpCode, message: parsedMessage };
}

export type AiFailureReason =
  | 'cancelled'
  | 'auth_config'
  | 'context_overflow'
  | 'rate_limit_429'
  | 'service_unavailable_503'
  | 'timeout_504'
  | 'network_drop'
  | 'validation_400'
  | 'internal_500';

export function isAbortOrCancelError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    if (typeof err === 'string') {
      const lower = err.toLowerCase();
      return (
        lower.includes('cancelled') ||
        lower.includes('canceled') ||
        lower.includes('request_cancelled') ||
        lower.includes('aborted by client') ||
        lower.includes('aborted by user')
      );
    }
    return false;
  }
  const candidate = err as { name?: string; status?: number; code?: string; message?: string };
  if (candidate.status === 504 || candidate.status === 408 || candidate.code === 'ETIMEDOUT') {
    return false;
  }
  if (candidate.status === 499 || candidate.code === 'ERR_CANCELED') {
    return true;
  }
  const lower = extractErrorMessage(err).toLowerCase();
  if (
    candidate.name === 'AbortError' ||
    candidate.name === 'AiQueueAbortedError' ||
    lower.includes('request_cancelled') ||
    lower.includes('cancelled by') ||
    lower.includes('canceled by') ||
    lower.includes('aborted by client') ||
    lower.includes('aborted by user') ||
    lower.includes('generation stopped') ||
    lower.includes('signal is aborted')
  ) {
    return !lower.includes('timed out') && !lower.includes('timeout');
  }
  return false;
}

export function isNonRetryableConfigError(err: unknown): boolean {
  if (isPayloadTooLargeOrContextError(err)) return false;
  const { httpCode, message } = formatGeminiError(err);
  const rawLower = extractErrorMessage(err).toLowerCase();
  const combined = `${message.toLowerCase()} ${rawLower}`;

  if (
    combined.includes('gemini_api_key is not configured') ||
    combined.includes('api_key_invalid') ||
    combined.includes('api key not valid') ||
    combined.includes('invalid api key') ||
    combined.includes('missing api key') ||
    combined.includes('permission_denied') ||
    combined.includes('unauthenticated')
  ) {
    return true;
  }
  if (httpCode === 401 || httpCode === 403 || httpCode === 404) {
    return true;
  }
  if (httpCode === 400) {
    // 400 Invalid argument is permanent unless it was a context/tool error checked earlier
    return !isTransientHighDemandErrorRawCheck(combined);
  }
  return false;
}

function isTransientHighDemandErrorRawCheck(lower: string): boolean {
  return (
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('overloaded') ||
    lower.includes('capacity') ||
    lower.includes('try again') ||
    lower.includes('temporarily') ||
    lower.includes('timeout') ||
    lower.includes('timed out')
  );
}

export function classifyAiFailureReason(err: unknown): AiFailureReason {
  if (isAbortOrCancelError(err)) return 'cancelled';
  if (isPayloadTooLargeOrContextError(err)) return 'context_overflow';
  if (isNonRetryableConfigError(err)) {
    const { httpCode } = formatGeminiError(err);
    const rawLower = extractErrorMessage(err).toLowerCase();
    if (
      httpCode === 401 ||
      httpCode === 403 ||
      rawLower.includes('api key') ||
      rawLower.includes('api_key_invalid') ||
      rawLower.includes('gemini_api_key') ||
      rawLower.includes('permission') ||
      rawLower.includes('unauthorized') ||
      rawLower.includes('unauthenticated')
    ) {
      return 'auth_config';
    }
    return 'validation_400';
  }

  const { httpCode, message } = formatGeminiError(err);
  const rawLower = extractErrorMessage(err).toLowerCase();
  const lower = `${message.toLowerCase()} ${rawLower}`;

  if (
    httpCode === 429 ||
    lower.includes('rate limit') ||
    lower.includes('resource_exhausted') ||
    lower.includes('too many requests')
  ) {
    return 'rate_limit_429';
  }
  if (
    httpCode === 504 ||
    httpCode === 408 ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('etimedout') ||
    lower.includes('stalled')
  ) {
    return 'timeout_504';
  }
  if (
    httpCode === 503 ||
    httpCode === 502 ||
    httpCode === 529 ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('capacity') ||
    lower.includes('queue')
  ) {
    return 'service_unavailable_503';
  }
  if (
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('econnaborted') ||
    lower.includes('epipe') ||
    lower.includes('enotfound') ||
    lower.includes('socket hang up') ||
    lower.includes('stream closed') ||
    lower.includes('network error')
  ) {
    return 'network_drop';
  }
  return 'internal_500';
}

export function extractRetryAfterMs(err: unknown): number | undefined {
  const raw = extractErrorMessage(err);
  const headerObj = err && typeof err === 'object' ? (err as { retryAfterMs?: unknown; headers?: unknown }) : null;
  if (headerObj && typeof headerObj.retryAfterMs === 'number' && Number.isFinite(headerObj.retryAfterMs) && headerObj.retryAfterMs > 0) {
    return Math.min(Math.max(Math.round(headerObj.retryAfterMs), 400), 15_000);
  }
  const secMatch =
    raw.match(/retry(?:\s+after|\s+in)?\s*[:=]?\s*(\d+(?:\.\d+)?)\s*s(?:ec(?:ond)?s?)?/i) ||
    raw.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (secMatch) {
    const secs = Number.parseFloat(secMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(Math.max(Math.round(secs * 1000), 400), 15_000);
    }
  }
  const msMatch = raw.match(/retry(?:\s+after|\s+in)?\s*[:=]?\s*(\d+)\s*ms/i);
  if (msMatch) {
    const ms = Number.parseInt(msMatch[1], 10);
    if (Number.isFinite(ms) && ms > 0) {
      return Math.min(Math.max(ms, 400), 15_000);
    }
  }
  return undefined;
}

export function isPayloadTooLargeOrContextError(err: unknown): boolean {
  const { httpCode, message } = formatGeminiError(err);
  const rawLower = extractErrorMessage(err).toLowerCase();
  const lower = `${message.toLowerCase()} ${rawLower}`;

  if (httpCode === 413) return true;
  if (
    lower.includes('payload too large') ||
    lower.includes('request payload size exceeds') ||
    lower.includes('exceeds the maximum number of tokens') ||
    lower.includes('token count') ||
    lower.includes('context length') ||
    lower.includes('input is too long') ||
    lower.includes('request too large') ||
    lower.includes('too many tokens') ||
    lower.includes('maximum context')
  ) {
    return true;
  }
  return false;
}

export function isTransientHighDemandError(err: unknown): boolean {
  if (isAbortOrCancelError(err)) {
    return false;
  }
  const { httpCode, message } = formatGeminiError(err);
  const rawLower = extractErrorMessage(err).toLowerCase();
  const lower = `${message.toLowerCase()} ${rawLower}`;

  // Never retry missing/invalid API key or permanent auth failures
  if (
    lower.includes('gemini_api_key is not configured') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    httpCode === 401 ||
    httpCode === 403 ||
    httpCode === 404
  ) {
    return false;
  }

  if (
    httpCode === 408 ||
    httpCode === 429 ||
    httpCode === 500 ||
    httpCode === 502 ||
    httpCode === 503 ||
    httpCode === 504 ||
    httpCode === 529
  ) {
    return true;
  }
  return (
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota exceeded') ||
    lower.includes('rate limit') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('overloaded') ||
    lower.includes('capacity') ||
    lower.includes('try again') ||
    lower.includes('temporarily') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('stalled') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('econnaborted') ||
    lower.includes('epipe') ||
    lower.includes('enotfound') ||
    lower.includes('socket hang up') ||
    lower.includes('stream closed') ||
    lower.includes('network error') ||
    lower.includes('internal error encountered') ||
    lower.includes('empty response')
  );
}

export type FriendlyErrorCategory =
  | 'validation'
  | 'auth'
  | 'network'
  | 'ai_model'
  | 'document'
  | 'storage'
  | 'internal';

export interface UserFriendlyError {
  message: string;
  retryable: boolean;
  category: FriendlyErrorCategory;
  errorId?: string;
}

export const DEFAULT_FRIENDLY_ERROR_MESSAGE =
  'We encountered a temporary issue. Your request has not been completed. Please try again.';

export function classifyErrorCategory(
  err: unknown,
  context?: 'chat' | 'upload' | 'auth' | 'network' | 'general'
): FriendlyErrorCategory {
  if (context === 'upload') return 'document';
  if (context === 'auth') return 'auth';
  if (context === 'network') return 'network';

  const status = (err as { status?: number })?.status;
  const rawLower = extractErrorMessage(err).toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    rawLower.includes('session expired') ||
    rawLower.includes('unauthorized') ||
    rawLower.includes('sign-in required') ||
    rawLower.includes('gemini_api_key') ||
    rawLower.includes('api_key_invalid') ||
    rawLower.includes('api key not valid') ||
    rawLower.includes('invalid api key')
  ) {
    return 'auth';
  }
  if (
    status === 400 ||
    status === 413 ||
    isPayloadTooLargeOrContextError(err) ||
    rawLower.includes('please enter a message') ||
    rawLower.includes('invalid payload')
  ) {
    return 'validation';
  }
  if (
    rawLower.includes('offline') ||
    rawLower.includes('network') ||
    rawLower.includes('failed to fetch') ||
    rawLower.includes('fetch failed') ||
    rawLower.includes('websocket') ||
    rawLower.includes('econnreset') ||
    rawLower.includes('enotfound') ||
    rawLower.includes('stream closed')
  ) {
    return 'network';
  }
  if (
    rawLower.includes('extract') ||
    rawLower.includes('unsupported file') ||
    rawLower.includes('file size') ||
    rawLower.includes('upload')
  ) {
    return 'document';
  }
  if (
    rawLower.includes('storage') ||
    rawLower.includes('enoent') ||
    rawLower.includes('enospc') ||
    rawLower.includes('disk')
  ) {
    return 'storage';
  }
  if (
    context === 'chat' ||
    status === 429 ||
    status === 503 ||
    status === 504 ||
    isTransientHighDemandError(err)
  ) {
    return 'ai_model';
  }
  return 'internal';
}

export function toUserFriendlyError(
  err: unknown,
  options?: {
    errorId?: string;
    context?: 'chat' | 'upload' | 'auth' | 'network' | 'general';
    isOffline?: boolean;
  }
): UserFriendlyError {
  const errorId = options?.errorId;
  if (options?.isOffline) {
    return {
      message: 'You appear to be offline. Please check your internet connection and try again.',
      retryable: true,
      category: 'network',
      errorId,
    };
  }

  if (isAbortOrCancelError(err)) {
    return {
      message: 'Response generation was stopped before completion. You can edit or retry your prompt anytime.',
      retryable: true,
      category: 'internal',
      errorId,
    };
  }

  const raw = extractErrorMessage(err);
  const rawLower = raw.toLowerCase();
  const category = classifyErrorCategory(err, options?.context);
  const status = (err as { status?: number })?.status;

  if (
    rawLower.includes('gemini_api_key') ||
    rawLower.includes('api_key_invalid') ||
    rawLower.includes('api key not valid') ||
    rawLower.includes('invalid api key')
  ) {
    return {
      message:
        'AI response generation is temporarily unavailable due to a service configuration issue. Please contact your administrator.',
      retryable: false,
      category: 'auth',
      errorId,
    };
  }

  if (category === 'auth' || status === 401) {
    return {
      message: 'Your session has expired or requires sign-in. Please sign in again to continue.',
      retryable: false,
      category: 'auth',
      errorId,
    };
  }

  if (isPayloadTooLargeOrContextError(err)) {
    return {
      message:
        'This request is larger than the current processing limit. Try shortening your message, starting a new chat, or attaching smaller files.',
      retryable: false,
      category: 'validation',
      errorId,
    };
  }

  if (category === 'document') {
    if (rawLower.includes('exceed') || rawLower.includes('too large') || rawLower.includes('limit')) {
      return {
        message: 'That file exceeds the supported upload size. Please try a smaller file or compress it first.',
        retryable: false,
        category: 'document',
        errorId,
      };
    }
    return {
      message:
        'We could not process that file. Please verify the file is not corrupted or password-protected, then try again.',
      retryable: true,
      category: 'document',
      errorId,
    };
  }

  if (category === 'network') {
    return {
      message:
        'The connection was interrupted before the response completed. Please check your network and try again.',
      retryable: true,
      category: 'network',
      errorId,
    };
  }

  if (rawLower.includes('rate limit') || rawLower.includes('resource_exhausted') || status === 429) {
    return {
      message:
        'The service is briefly busy due to high request volume. Please wait a few seconds and try again.',
      retryable: true,
      category: 'ai_model',
      errorId,
    };
  }

  if (
    rawLower.includes('timed out') ||
    rawLower.includes('timeout') ||
    rawLower.includes('stalled') ||
    status === 504 ||
    status === 408
  ) {
    return {
      message:
        'The response took longer than expected to stream. Please try again — shorter prompts or a fresh retry usually complete quickly.',
      retryable: true,
      category: 'ai_model',
      errorId,
    };
  }

  if (
    rawLower.includes('high demand') ||
    rawLower.includes('unavailable') ||
    rawLower.includes('overloaded') ||
    status === 503
  ) {
    return {
      message:
        'The AI service is experiencing temporary high demand after automatic retries. Your request has not been completed. Please try again shortly.',
      retryable: true,
      category: 'ai_model',
      errorId,
    };
  }

  if (rawLower.includes('duplicate') || rawLower.includes('already being processed')) {
    return {
      message: 'This request is already being processed. Please wait a moment for it to finish.',
      retryable: false,
      category: 'validation',
      errorId,
    };
  }

  if (
    category === 'validation' &&
    raw.length > 0 &&
    raw.length <= 220 &&
    !rawLower.includes('api key') &&
    !rawLower.includes('gemini') &&
    !rawLower.includes('{') &&
    !rawLower.includes('stack')
  ) {
    return {
      message: raw,
      retryable: false,
      category: 'validation',
      errorId,
    };
  }

  return {
    message: DEFAULT_FRIENDLY_ERROR_MESSAGE,
    retryable: true,
    category,
    errorId,
  };
}
