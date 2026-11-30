import { useState, useRef } from 'react';
import type {
  Card,
  CardMode,
  ExpressCategory,
  Language,
  ScreenName,
} from '../../types/echotap';
import { LanguageToggle } from './LanguageToggle';
import { playCardAudio } from '../../services/audioService';

interface Props {
  mode: CardMode;
  cards: Card[];
  lang: Language;
  volume: number;
  visibleCount: number;
  onLangChange: (lang: Language) => void;
  onNavigate: (screen: ScreenName) => void;
}

export function CardGridScreen({
  mode,
  cards,
  lang,
  volume,
  visibleCount,
  onLangChange,
  onNavigate,
}: Props) {
  const [category, setCategory] = useState<ExpressCategory>('needs');
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [page, setPage] = useState(0);
  const timerRef = useRef<number | null>(null);

  const isLearn = mode === 'learn';
  const theme = isLearn ? 'green' : 'blue';

  const matchingCards = cards
    .filter((c) => {
      if (c.mode !== mode || !c.visible) return false;
      if (!isLearn) {
        return (c.category ?? 'needs') === category;
      }
      return true;
    })
    .sort((a, b) => a.order - b.order);

  // Show `visibleCount` cards at a time (the teacher's "pictures per screen" setting)
  // and let students page through the rest with large Next / Back buttons.
  const perPage = Math.max(1, visibleCount);
  const pageCount = Math.max(1, Math.ceil(matchingCards.length / perPage));
  const currentPage = Math.min(page, pageCount - 1); // stays valid if cards are removed
  const displayedCards = matchingCards.slice(currentPage * perPage, (currentPage + 1) * perPage);

  const goToPage = (next: number) => {
    setPage(Math.min(Math.max(next, 0), pageCount - 1));
    setSelectedCard(null);
  };

  const triggerSpeak = (card: Card, targetLang: Language = lang) => {
    setSelectedCard(card);
    setIsPlaying(true);
    playCardAudio(card, targetLang, volume);

    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setIsPlaying(false);
    }, 1500);
  };

  const handleLanguageChange = (nextLang: Language) => {
    onLangChange(nextLang);
    if (selectedCard) {
      triggerSpeak(selectedCard, nextLang);
    }
  };

  const handleRepeat = () => {
    const target = selectedCard ?? displayedCards[0];
    if (target) {
      triggerSpeak(target, lang);
    }
  };

  return (
    <section className={`et-screen grid-screen ${theme}`}>
      <header className="top-bar">
        <button
          type="button"
          className="home-chip"
          onClick={() => onNavigate('home')}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 10.5L12 3l9 7.5" />
            <path d="M5 9.5V20h14V9.5" />
          </svg>
          <span>Home</span>
        </button>
        <h1 className="page-title">{isLearn ? 'Learn' : 'Express'}</h1>
      </header>

      
      <LanguageToggle lang={lang} theme={theme} onChange={handleLanguageChange} />

    
      {isLearn ? (
        <p className="hint-text">
          {selectedCard
            ? `Audio simulated · ${lang === 'bm' ? 'Malay' : 'Chinese'}`
            : 'Tap a picture to hear the word'}
        </p>
      ) : (
        <div className="cat-tabs">
          <button
            type="button"
            className={category === 'needs' ? 'active' : ''}
            onClick={() => {
              setCategory('needs');
              setSelectedCard(null);
              setPage(0);
            }}
          >
            Needs {category === 'needs' && <span>✓</span>}
          </button>
          <button
            type="button"
            className={category === 'feelings' ? 'active' : ''}
            onClick={() => {
              setCategory('feelings');
              setSelectedCard(null);
              setPage(0);
            }}
          >
            Feelings {category === 'feelings' && <span>✓</span>}
          </button>
        </div>
      )}

      
      <div className="cards-grid">
        {displayedCards.map((card) => {
          const active = selectedCard?.id === card.id;
          return (
            <button
              key={card.id}
              type="button"
              className={`pic-card ${active ? 'selected' : ''} ${active && isPlaying ? 'playing' : ''}`}
              onClick={() => triggerSpeak(card)}
            >
              <div className="pic-box">
                <img
                  src={card.image}
                  alt={lang === 'bm' ? card.labelBM : card.labelZH}
                />
              </div>
              <div className="pic-label">
                <span>{lang === 'bm' ? card.labelBM : card.labelZH}</span>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
              </div>
            </button>
          );
        })}
      </div>

      {pageCount > 1 && (
        <nav className={`page-nav ${theme}`} aria-label="More pictures">
          <button
            type="button"
            onClick={() => goToPage(currentPage - 1)}
            disabled={currentPage === 0}
            aria-label="Previous pictures"
          >
            <span aria-hidden="true">◀</span> Back
          </button>
          <span className="page-count" aria-live="polite">
            {currentPage + 1} / {pageCount}
          </span>
          <button
            type="button"
            onClick={() => goToPage(currentPage + 1)}
            disabled={currentPage === pageCount - 1}
            aria-label="Next pictures"
          >
            Next <span aria-hidden="true">▶</span>
          </button>
        </nav>
      )}

      <footer className="grid-footer">
        <button
          type="button"
          className={`repeat-btn ${theme}`}
          onClick={handleRepeat}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="17 1 21 5 17 9" />
            <path d="M3 11V9a4 4 0 0 1 4-4h14" />
            <polyline points="7 23 3 19 7 15" />
            <path d="M21 13v2a4 4 0 0 1-4 4H3" />
          </svg>
          <span>{isLearn ? 'Repeat Sound' : 'Repeat Audio'}</span>
        </button>

        
        <p className={`bottom-status ${selectedCard ? 'active' : ''}`}>
          {selectedCard
            ? lang === 'bm'
              ? selectedCard.labelBM
              : selectedCard.labelZH
            : isLearn
              ? 'Provisional pictures & words\nTeacher approval required'
              : 'Tap a picture to speak'}
        </p>

        {!isLearn && !selectedCard && (
          <p className="footer-note">Pictures &amp; translations need teacher approval</p>
        )}
      </footer>
    </section>
  );
}