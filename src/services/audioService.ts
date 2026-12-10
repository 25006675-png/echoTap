import type { Card, Language } from '../types/echotap';

let currentPlayback: AbortController | null = null;

// Preferred device voices, best first. Indonesian is a close fallback for these
// Malay words (air, epal, pisang, bola) when no Malay voice is installed.
const VOICE_LANGS: Record<Language, string[]> = {
  bm: ['ms-my', 'ms', 'id-id', 'id'],
  zh: ['zh-cn', 'zh-sg', 'zh-my', 'zh'],
};

// Voices load asynchronously in some browsers; ask early so they are ready.
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  window.speechSynthesis.getVoices();
}

// Spellings given to the computer voice only (cards still show the real label).
// Some Malay voices read common English-looking words the English way, e.g.
// Google's Malay voice says "Air" (water) like English "air". The old Malay
// spelling "ayer" makes the voice say it the Malay way. Teacher recordings,
// when uploaded, are always used instead and need no override.
const SPOKEN_SPELLING: Record<Language, Record<string, string>> = {
  bm: { air: 'ayer' },
  zh: {},
};

export function spokenText(label: string, lang: Language): string {
  return SPOKEN_SPELLING[lang][label.trim().toLowerCase()] ?? label;
}

function pickVoice(lang: Language): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  for (const wanted of VOICE_LANGS[lang]) {
    const match = voices.find((voice) => {
      const code = voice.lang.toLowerCase().replace('_', '-');
      return code === wanted || code.startsWith(wanted + '-');
    });
    if (match) return match;
  }
  return null;
}

export function stopAudio() {
  currentPlayback?.abort();
  currentPlayback = null;
}

function playRecording(audio: HTMLAudioElement, src: string, signal: AbortSignal) {
  return new Promise<boolean>((resolve) => {
    let finished = false;
    const finish = (played: boolean) => {
      if (finished) return;
      finished = true;
      signal.removeEventListener('abort', cancel);
      audio.onended = null;
      audio.onerror = null;
      resolve(played);
    };
    const cancel = () => {
      audio.pause();
      finish(false);
    };
    signal.addEventListener('abort', cancel, { once: true });
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    audio.src = src;
    audio.play().catch(() => finish(false));
  });
}

function speakLabel(label: string, lang: Language, volume: number, signal: AbortSignal) {
  const voice = 'speechSynthesis' in window ? pickVoice(lang) : null;
  if (!voice) return Promise.resolve(false);

  return new Promise<boolean>((resolve) => {
    const utterance = new SpeechSynthesisUtterance(spokenText(label, lang));
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.volume = volume;
    utterance.rate = 0.85;
    const finish = (played: boolean) => {
      signal.removeEventListener('abort', cancel);
      utterance.onend = null;
      utterance.onerror = null;
      resolve(played);
    };
    const cancel = () => {
      finish(false);
      window.speechSynthesis.cancel();
    };
    signal.addEventListener('abort', cancel, { once: true });
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    window.speechSynthesis.speak(utterance);
  });
}

export async function playCardSequence(cards: readonly Card[], lang: Language, volume = 0.85) {
  stopAudio();
  const playback = new AbortController();
  currentPlayback = playback;
  const { signal } = playback;

  // Reuse the element so later clips can follow the first on touch devices.
  const audio = new Audio();
  audio.volume = volume;

  let complete = true;
  for (const card of cards) {
    if (signal.aborted) return 'stopped';
    const src = lang === 'bm' ? card.audioBM : card.audioZH;
    if (src && await playRecording(audio, src, signal)) continue;
    if (signal.aborted) return 'stopped';
    const label = lang === 'bm' ? card.labelBM : card.labelZH;
    if (!await speakLabel(label, lang, volume, signal)) complete = false;
  }

  if (currentPlayback === playback) currentPlayback = null;
  if (signal.aborted) return 'stopped';
  return complete ? 'played' : 'unavailable';
}

export function playCardAudio(card: Card, lang: Language, volume = 0.85) {
  return playCardSequence([card], lang, volume);
}
