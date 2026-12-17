export const MIN_VOICE_ACTION_CONFIDENCE = 0.72;

export interface VoiceCapabilities {
  sttSupported: boolean;
  ttsSupported: boolean;
  permissionApiSupported: boolean;
}

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface VoiceLanguageOption {
  code: string;
  label: string;
}

export const SUPPORTED_VOICE_LANGUAGES: VoiceLanguageOption[] = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'si-LK', label: 'සිංහල (Sinhala)' },
  { code: 'ta-IN', label: 'தமிழ் (Tamil)' },
  { code: 'es-ES', label: 'Español' },
  { code: 'fr-FR', label: 'Français' },
  { code: 'de-DE', label: 'Deutsch' },
  { code: 'hi-IN', label: 'हिन्दी' },
  { code: 'ja-JP', label: '日本語' },
];

type WindowWithSpeech = Window & {
  SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
};

export function getSpeechRecognitionConstructor():
  | (new () => SpeechRecognitionInstanceLike)
  | null {
  if (typeof window === 'undefined') return null;
  const w = window as WindowWithSpeech;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function getVoiceCapabilities(): VoiceCapabilities {
  if (typeof window === 'undefined') {
    return { sttSupported: false, ttsSupported: false, permissionApiSupported: false };
  }
  const sttSupported = getSpeechRecognitionConstructor() !== null;
  const ttsSupported =
    typeof window.speechSynthesis !== 'undefined' &&
    typeof SpeechSynthesisUtterance !== 'undefined';
  const permissionApiSupported =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function';
  return { sttSupported, ttsSupported, permissionApiSupported };
}

export function isSensitiveVoiceCommand(text: string): boolean {
  const trimmed = text.trim();
  const isReadQuery =
    /^(?:what(?:'s| is| are)?|show|list|view|get|check|summarize|tell me|how)\b/i.test(trimmed);
  const hasExplicitMutation =
    /\b(create|add|delete|remove|move|reschedule|shift|complete|finish|mark|book|confirm|snooze|dismiss|remind|update|cancel)\b/i.test(
      trimmed,
    );
  if (hasExplicitMutation) return true;
  if (isReadQuery) return false;
  return /\b(schedule|new|set)\b/i.test(trimmed);
}

export function shouldRequireTranscriptReview(
  transcript: string,
  confidence: number | null,
): boolean {
  if (confidence !== null && confidence < MIN_VOICE_ACTION_CONFIDENCE) {
    return true;
  }
  return isSensitiveVoiceCommand(transcript);
}

export function createVoiceRecognizer(lang: string): SpeechRecognitionInstanceLike | null {
  const Ctor = getSpeechRecognitionConstructor();
  if (!Ctor) return null;
  const recognition = new Ctor();
  recognition.lang = lang;
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;
  return recognition;
}

export async function requestExplicitMicPermission(): Promise<{
  granted: boolean;
  reason?: string;
}> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.mediaDevices?.getUserMedia !== 'function'
  ) {
    return { granted: true };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    // Immediately stop tracks so zero raw microphone audio is buffered or persisted
    stream.getTracks().forEach((track) => track.stop());
    return { granted: true };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        granted: false,
        reason: 'Microphone permission was denied. Enable mic access in browser settings or type below.',
      };
    }
    return {
      granted: false,
      reason: 'No working microphone input device was found. Use the text input fallback below.',
    };
  }
}

export function formatSpeechForPlainText(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n+/g, '. ')
    .trim();
}

export function speakText(
  text: string,
  lang = 'en-US',
  onEnd?: () => void,
): boolean {
  if (
    typeof window === 'undefined' ||
    typeof window.speechSynthesis === 'undefined' ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return false;
  }
  const clean = formatSpeechForPlainText(text);
  if (!clean) return false;

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = lang;
  if (onEnd) {
    utterance.onend = onEnd;
    utterance.onerror = onEnd;
  }
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
    window.speechSynthesis.cancel();
  }
}
