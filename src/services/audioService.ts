import type { Card, Language } from '../types/echotap';

let currentAudio: HTMLAudioElement | null = null;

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
    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    utterance.lang = lang === 'bm' ? 'ms-MY' : 'zh-CN';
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