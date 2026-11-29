import { useEffect, useState } from 'react';
import type { AppSettings, Card, ScreenName } from './types/echotap';
import { MOCK_CARDS } from './data/mockCards';
import { stopAudio } from './services/audioService';
import { HomeScreen } from './components/student/HomeScreen';
import { CardGridScreen } from './components/student/CardGridScreen';

export default function App() {
  const [screen, setScreen] = useState<ScreenName>('home');
  const [cards, setCards] = useState<Card[]>(MOCK_CARDS);
  const [settings, setSettings] = useState<AppSettings>({
    lang: 'bm',
    volume: 0.85,
    visibleCount: 4,
  });

  useEffect(() => {
    fetch('/api/library/latest', { credentials: 'omit', cache: 'no-store' })
      .then((res) => (res.status === 204 || !res.ok ? null : res.json()))
      .then((release) => {
        if (!release || !Array.isArray(release.cards) || release.cards.length === 0) return;

        const mappedCards: Card[] = release.cards.map((item: any) => {
          const fallback = MOCK_CARDS.find((m) => m.id === item.id);
          const rawImage = item.image || item.imageUrl || '';
          const resolvedImage = rawImage
            ? rawImage.startsWith('/') || rawImage.startsWith('http') || rawImage.startsWith('data:')
              ? rawImage
              : `/api/library/media/${rawImage}`
            : fallback?.image || '';

          return {
            id: item.id,
            mode: item.mode,
            category: item.category ?? fallback?.category ?? 'needs',
            labelBM: item.labelBM ?? item.labelMs ?? fallback?.labelBM ?? '',
            labelZH: item.labelZH ?? item.labelZh ?? fallback?.labelZH ?? '',
            sentenceBM: item.sentenceBM ?? fallback?.sentenceBM ?? item.labelMs ?? '',
            sentenceZH: item.sentenceZH ?? fallback?.sentenceZH ?? item.labelZh ?? '',
            image: resolvedImage,
            audioBM: item.audioBM ?? item.audioMs ?? '',
            audioZH: item.audioZH ?? item.audioZh ?? '',
            order: item.order ?? 1,
            visible: item.visible ?? true,
          };
        });

        setCards(mappedCards);

        if (release.settings) {
          setSettings((prev) => ({
            ...prev,
            lang: release.settings.defaultLanguage === 'zh' ? 'zh' : 'bm',
            visibleCount: release.settings.visibleCardLimit ?? prev.visibleCount,
            volume:
              typeof release.settings.volume === 'number'
                ? release.settings.volume / 100
                : prev.volume,
          }));
        }
      })
      .catch(() => {});
  }, []);

  const handleNavigate = (next: ScreenName) => {
    stopAudio();
    if (next === 'pin' || next === 'teacher') {
      window.location.href = '/staff-editor/?staff=1';
      return;
    }
    setScreen(next);
  };

  return (
    <div id="app">
      {screen === 'home' && <HomeScreen onNavigate={handleNavigate} />}

      {(screen === 'learn' || screen === 'express') && (
        <CardGridScreen
          mode={screen}
          cards={cards}
          lang={settings.lang}
          volume={settings.volume}
          visibleCount={settings.visibleCount}
          onLangChange={(lang) => setSettings((s) => ({ ...s, lang }))}
          onNavigate={handleNavigate}
        />
      )}
    </div>
  );
}