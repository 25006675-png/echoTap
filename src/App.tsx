import { useState } from 'react';
import type { AppSettings, Card, ScreenName } from './types/echotap';
import { MOCK_CARDS } from './data/mockCards';
import { stopAudio } from './services/audioService';
import { HomeScreen } from './components/student/HomeScreen';
import { CardGridScreen } from './components/student/CardGridScreen';

export default function App() {
  const [screen, setScreen] = useState<ScreenName>('home');
  const [cards] = useState<Card[]>(MOCK_CARDS);
  const [settings, setSettings] = useState<AppSettings>({
    lang: 'bm',
    volume: 0.85,
    visibleCount: 4,
  });

  const handleNavigate = (next: ScreenName) => {
    stopAudio();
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

      {(screen === 'pin' || screen === 'teacher') && (
        <section className="et-screen" style={{ justifyContent: 'center', alignItems: 'center', gap: 16 }}>
          <h2>Teacher Controls (Builder 2 Area)</h2>
          <p style={{ color: '#6b726d' }}>Waiting for Teacher UI integration...</p>
          <button
            type="button"
            className="teacher-btn"
            onClick={() => handleNavigate('home')}
          >
            Back to Home
          </button>
        </section>
      )}
    </div>
  );
}