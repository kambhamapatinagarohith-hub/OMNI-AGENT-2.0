import { GoogleGenAI } from '@google/genai';

const USER_AGENT_HEADER = { 'User-Agent': 'aistudio-build' };

let defaultClient: GoogleGenAI | null = null;
let liveClient: GoogleGenAI | null = null;
let audioClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

function readApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    defaultClient = null;
    liveClient = null;
    audioClient = null;
  }
  return apiKey;
}

/**
 * Default Interactions API client (`gemini-4-carbon`, `gemini-4-neon`,
 * `gemini-helium`, `gemini-3.5-flash-lite`, document analysis).
 */
export function getDefaultGeminiClient(): GoogleGenAI {
  const apiKey = readApiKey();
  if (!defaultClient) {
    defaultClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: USER_AGENT_HEADER },
    });
  }
  return defaultClient;
}

/**
 * Dedicated v1beta client for Live API sessions (`gemini-4-live-translate`,
 * `gemini-3.5-transcribe-live`).
 */
export function getLiveGeminiClient(): GoogleGenAI {
  const apiKey = readApiKey();
  if (!liveClient) {
    liveClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: USER_AGENT_HEADER },
    });
  }
  return liveClient;
}

/**
 * Dedicated v1beta client for audio transcription (`gemini-3.5-transcribe`).
 */
export function getAudioGeminiClient(): GoogleGenAI {
  const apiKey = readApiKey();
  if (!audioClient) {
    audioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: USER_AGENT_HEADER },
    });
  }
  return audioClient;
}
