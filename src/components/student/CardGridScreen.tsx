import { useEffect, useState, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import type {
  Card,
  CardMode,
  ExpressCategory,
  Language,
  ScreenName,
} from '../../types/echotap';
import { LanguageToggle } from './LanguageToggle';
import { HomeButton } from './HomeButton';
import { playCardAudio, playCardSequence, stopAudio } from '../../services/audioService';

interface Props {
  mode: CardMode;
  cards: Card[];
  lang: Language;
  volume: number;
  visibleCount: number;
  onLangChange: (lang: Language) => void;
  onNavigate: (screen: ScreenName) => void;
}

const expressGroups: { id: ExpressCategory; label: string }[] = [
  { id: 'quick', label: 'Quick words' },
  { id: 'needs', label: 'Needs' },
  { id: 'feelings', label: 'Feelings' },
  { id: 'actions', label: 'Actions' },
];

const messageActionPaths = {
  speak: 'M3 9v6h4l5 4V5L7 9H3Zm12.5-.5a5 5 0 0 1 0 7m3-10a9 9 0 0 1 0 13',
  stop: 'M7 7h10v10H7z',
  undo: 'm9 14-5-5 5-5M4 9h10a5 5 0 0 1 0 10h-2',
  clear: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5',
};

function MessageActionIcon({ action }: { action: keyof typeof messageActionPaths }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={messageActionPaths[action]} />
    </svg>
  );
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
  const [category, setCategory] = useState<ExpressCategory>('quick');
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [page, setPage] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [isBuilding, setIsBuilding] = useState(false);
  const [sentenceIds, setSentenceIds] = useState<string[]>([]);
  const [sentencePlayback, setSentencePlayback] = useState<'idle' | 'playing' | 'unavailable'>('idle');
  const timerRef = useRef<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const groupTitleRef = useRef<HTMLHeadingElement>(null);
  const focusAfterToggle = useRef(false);

  const isLearn = mode === 'learn';
  const theme = isLearn ? 'green' : 'blue';
  const visibleCards = cards.filter((card) => card.mode === mode && card.visible);
  const groups = expressGroups.filter(({ id }) => (
    visibleCards.some((card) => (card.category ?? 'needs') === id)
  ));
  const activeGroup = groups.find(({ id }) => id === category) ?? groups[0];
  const hasCategoryTabs = groups.length > 1;
  const sentence = sentenceIds.flatMap((id) => {
    const card = cards.find((item) => item.id === id && item.mode === 'express' && item.visible);
    return card ? [card] : [];
  });

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    stopAudio();
  }, []);

  const matchingCards = visibleCards
    .filter((card) => isLearn || (card.category ?? 'needs') === activeGroup?.id)
    .sort((a, b) => a.order - b.order);

  // Learn uses pages. Express starts with the teacher's picture limit and can expand.
  const perPage = Math.max(1, visibleCount);
  const pageCount = Math.max(1, Math.ceil(matchingCards.length / perPage));
  const currentPage = Math.min(page, pageCount - 1); // stays valid if cards are removed
  const firstCard = isLearn ? currentPage * perPage : 0;
  const hasMoreCards = matchingCards.length > perPage;
  const displayedCards = showAll
    ? matchingCards
    : matchingCards.slice(firstCard, firstCard + perPage);

  useEffect(() => {
    if (!focusAfterToggle.current) return;
    focusAfterToggle.current = false;
    const firstExtraCard = showAll ? gridRef.current?.querySelectorAll('button')[perPage] : undefined;
    if (firstExtraCard) {
      firstExtraCard.focus();
    } else {
      groupTitleRef.current?.focus({ preventScroll: true });
      groupTitleRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [perPage, showAll]);

  const setExpandedView = (expanded: boolean) => {
    focusAfterToggle.current = true;
    setShowAll(expanded);
  };

  const goToPage = (next: number) => {
    setPage(Math.min(Math.max(next, 0), pageCount - 1));
    setSelectedCard(null);
  };

  const selectGroup = (id: ExpressCategory) => {
    if (id === activeGroup?.id) return;
    setCategory(id);
    goToPage(0);
    if (showAll) window.scrollTo(0, 0);
  };

  const handleCategoryKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = groups.findIndex(({ id }) => id === activeGroup?.id);
    let next: number;
    switch (event.key) {
      case 'ArrowRight': next = (current + 1) % groups.length; break;
      case 'ArrowLeft': next = (current + groups.length - 1) % groups.length; break;
      case 'Home': next = 0; break;
      case 'End': next = groups.length - 1; break;
      default: return;
    }
    event.preventDefault();
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus({ preventScroll: true });
    selectGroup(groups[next].id);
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
    if (isBuilding) {
      stopSentence();
    } else if (selectedCard) {
      triggerSpeak(selectedCard, nextLang);
    }
  };

  const stopSentence = () => {
    stopAudio();
    setSentencePlayback('idle');
  };

  const updateSentence = (next: Card[]) => {
    stopSentence();
    setSentenceIds(next.map((card) => card.id));
  };

  const speakSentence = async () => {
    setSentencePlayback('playing');
    const result = await playCardSequence(sentence, lang, volume);
    if (result !== 'stopped') {
      setSentencePlayback(result === 'played' ? 'idle' : 'unavailable');
    }
  };

  const toggleSentenceBuilder = () => {
    stopSentence();
    setSelectedCard(null);
    setIsPlaying(false);
    setIsBuilding((building) => !building);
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
        <HomeButton onHome={() => onNavigate('home')} />
        <h1 className="page-title">{isLearn ? 'Learn' : 'Express'}</h1>
      </header>

      
      <LanguageToggle lang={lang} theme={theme} onChange={handleLanguageChange} />

      {!isLearn && (
        <button
          type="button"
          className="sentence-toggle"
          aria-pressed={isBuilding}
          onClick={toggleSentenceBuilder}
        >
          Combine pictures
        </button>
      )}

      {isBuilding && (
        <section className="sentence-builder" aria-label="Your message">
          <div aria-live="polite" aria-atomic="true">
            {sentence.length ? (
              <ol className="sentence-pictures">
                {sentence.map((card, index) => (
                  <li key={`${index}-${card.id}`}>
                    {card.image && (
                      <img src={card.image} alt=""
                        className={card.id.startsWith('supplied-') ? 'supplied-card-art' : undefined} />
                    )}
                    <span>{lang === 'bm' ? card.labelBM : card.labelZH}</span>
                  </li>
                ))}
              </ol>
            ) : <p>Tap Add on a picture, then tap Speak.</p>}
          </div>
          <div className="sentence-actions">
            <button
              type="button"
              className="sentence-speak"
              disabled={!sentence.length && sentencePlayback !== 'playing'}
              onClick={sentencePlayback === 'playing' ? stopSentence : speakSentence}
            >
              <MessageActionIcon action={sentencePlayback === 'playing' ? 'stop' : 'speak'} />
              <span>{sentencePlayback === 'playing' ? 'Stop' : 'Speak'}</span>
            </button>
            <button type="button" disabled={!sentence.length} onClick={() => updateSentence(sentence.slice(0, -1))}>
              <MessageActionIcon action="undo" />
              <span>Undo</span>
            </button>
            <button type="button" disabled={!sentence.length} onClick={() => updateSentence([])}>
              <MessageActionIcon action="clear" />
              <span>Clear</span>
            </button>
          </div>
          {sentencePlayback === 'unavailable' && (
            <p role="status">Some pictures have no playable audio in this language.</p>
          )}
        </section>
      )}

    
      {isLearn ? (
        <p className="hint-text">
          {selectedCard
            ? `Audio simulated · ${lang === 'bm' ? 'Malay' : 'Chinese'}`
            : 'Tap a picture to hear the word'}
        </p>
      ) : (
        <div className={showAll ? 'express-browse scrolling' : 'express-browse'}>
          {hasCategoryTabs && (
            <div className="cat-tabs" role="tablist" aria-label="Picture categories" onKeyDown={handleCategoryKeys}>
              {groups.map(({ id, label }) => (
                <button
                  key={id}
                  id={`picture-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={activeGroup.id === id}
                  aria-controls="picture-grid"
                  tabIndex={activeGroup.id === id ? 0 : -1}
                  onClick={() => selectGroup(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {activeGroup && (
            <div className="card-view">
              <div className="card-view-label">
                <h2 ref={groupTitleRef} tabIndex={-1}>{activeGroup.label}</h2>
                <span aria-live="polite">
                  {!showAll && hasMoreCards && `${displayedCards.length} of `}
                  {matchingCards.length} {matchingCards.length === 1 ? 'picture' : 'pictures'}
                </span>
              </div>
              {showAll && (
                <button
                  type="button"
                  aria-controls="picture-grid"
                  aria-expanded="true"
                  onClick={() => setExpandedView(false)}
                >
                  Show fewer cards
                </button>
              )}
            </div>
          )}
        </div>
      )}

      
      <div
        className="cards-grid"
        id="picture-grid"
        ref={gridRef}
        role={hasCategoryTabs ? 'tabpanel' : undefined}
        aria-labelledby={hasCategoryTabs ? `picture-tab-${activeGroup.id}` : undefined}
      >
        {displayedCards.map((card) => {
          const active = selectedCard?.id === card.id;
          const label = lang === 'bm' ? card.labelBM : card.labelZH;
          const inMessage = isBuilding && sentence.some((picture) => picture.id === card.id);
          return (
            <button
              key={card.id}
              type="button"
              className={`pic-card ${active ? 'selected' : ''} ${active && isPlaying ? 'playing' : ''} ${inMessage ? 'in-message' : ''}`}
              aria-label={isBuilding ? `Add ${label}` : undefined}
              onClick={() => isBuilding ? updateSentence([...sentence, card]) : triggerSpeak(card)}
            >
              <div className="pic-box">
                {card.image && (
                  <img src={card.image} alt=""
                    className={card.id.startsWith('supplied-') ? 'supplied-card-art' : undefined} />
                )}
              </div>
              <div className="pic-label">
                <span>{label}</span>
                {!isBuilding && (
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                  </svg>
                )}
              </div>
              {isBuilding && (
                <span className="pic-add-action" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                    strokeWidth="2.5" strokeLinecap="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  Add
                </span>
              )}
            </button>
          );
        })}
      </div>

      {!isLearn && hasMoreCards && !showAll && (
        <button
          type="button"
          className="browse-more"
          aria-controls="picture-grid"
          aria-expanded="false"
          onClick={() => setExpandedView(true)}
        >
          Show more cards
        </button>
      )}

      {isLearn && pageCount > 1 && (
        <nav className="page-nav" aria-label="More pictures">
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

      {!isBuilding && <footer className="grid-footer">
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
      </footer>}
    </section>
  );
}
