import { useEffect, useRef, useState } from 'react';
import type { AppSettings, Card, ScreenName } from './types/echotap';
import { MOCK_CARDS } from './data/mockCards';
import { stopAudio } from './services/audioService';
import { startLibrarySync } from './services/librarySync';
import type { LocalRelease, PublishedCard, SyncStatus } from './services/librarySync';
import { HomeScreen } from './components/student/HomeScreen';
import { CardGridScreen } from './components/student/CardGridScreen';
import { SyncStatusBadge } from './components/student/SyncStatusBadge';
import { SocialStoryScreen } from './components/student/SocialStoryScreen';

/** Map a published card (shared library format) to the student app's card format. */
function toStudentCard(item: PublishedCard): Card {
  const fallback = MOCK_CARDS.find((m) => m.id === item.id);
  const extra = item as PublishedCard & Partial<Card>;
  return {
    id: item.id,
    mode: item.mode,
    category: extra.category ?? fallback?.category ?? 'needs',
    labelBM: item.labelMs ?? fallback?.labelBM ?? '',
    labelZH: item.labelZh ?? fallback?.labelZH ?? '',
    sentenceBM: extra.sentenceBM ?? fallback?.sentenceBM ?? item.labelMs ?? '',
    sentenceZH: extra.sentenceZH ?? fallback?.sentenceZH ?? item.labelZh ?? '',
    // Media fields already point at files saved on this device.
    image: item.image || fallback?.image || '',
    audioBM: item.audioMs ?? '',
    audioZH: item.audioZh ?? '',
    order: item.order ?? 1,
    visible: item.visible ?? true,
  };
}

export default function App() {
  const [screen, setScreen] = useState<ScreenName>('home');
  const [cards, setCards] = useState<Card[]>(MOCK_CARDS);
  const [settings, setSettings] = useState<AppSettings>({
    lang: 'bm',
    volume: 0.85,
    visibleCount: 4,
  });
  const [sync, setSync] = useState<SyncStatus>({ state: 'loading', version: null });
  const appliedVersion = useRef<number | null>(null);

  useEffect(() => {
    return startLibrarySync((status: SyncStatus, release: LocalRelease | null) => {
      setSync(status);
      if (!release || release.version === appliedVersion.current) return;
      appliedVersion.current = release.version;
      setCards(release.cards.map(toStudentCard));

      // Apply the published settings when a new version arrives, not on every check,
      // so a student's language choice is not reset while they are using the app.
      const published = release.settings ?? {};
      setSettings((prev) => ({
        ...prev,
        lang: published.defaultLanguage === 'zh' ? 'zh' : 'bm',
        visibleCount: published.visibleCardLimit ?? prev.visibleCount,
        volume: typeof published.volume === 'number' ? published.volume / 100 : prev.volume,
      }));
    });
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
      {screen === 'home' && (
        <>
          <HomeScreen onNavigate={handleNavigate} />
          <SyncStatusBadge status={sync} />
        </>
      )}

      {(screen === 'learn' || screen === 'express') && (
        <CardGridScreen
          key={screen}
          mode={screen}
          cards={cards}
          lang={settings.lang}
          volume={settings.volume}
          visibleCount={settings.visibleCount}
          onLangChange={(lang) => setSettings((s) => ({ ...s, lang }))}
          onNavigate={handleNavigate}
        />
      )}
      {screen === 'stories' && (
        <SocialStoryScreen
          initialLanguage={settings.lang}
          onHome={() => handleNavigate('home')}
        />
      )}
    </div>
  );
}
