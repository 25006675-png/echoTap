import type { Card, Language } from '../types/echotap';

let currentAudio: HTMLAudioElement | null = null;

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
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
}

export function playCardAudio(card: Card, lang: Language, volume = 0.85) {
  stopAudio();

  
  const textToSpeak = lang === 'bm' ? card.labelBM : card.labelZH;
  const audioSrc = lang === 'bm' ? card.audioBM : card.audioZH;

  const fallbackSpeech = () => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    // Only speak with a voice for the right language. Without one, browsers fall
    // back to an English voice (e.g. Malay "Air" said as English "air"), which is
    // worse than silence. Teacher recordings remain the intended audio.
    const voice = pickVoice(lang);
    if (!voice) return;
    const utterance = new SpeechSynthesisUtterance(spokenText(textToSpeak, lang));
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.volume = volume;
    utterance.rate = 0.85;
    window.speechSynthesis.speak(utterance);
  };

  if (!audioSrc) {
    fallbackSpeech();
    return;
  }

  const audio = new Audio(audioSrc);
  audio.volume = volume;
  audio.onerror = fallbackSpeech;
  audio.play().catch(fallbackSpeech);
  currentAudio = audio;
}