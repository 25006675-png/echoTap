import type { ScreenName } from '../../types/echotap';

interface Props {
  onNavigate: (screen: ScreenName) => void;
}

export function HomeScreen({ onNavigate }: Props) {
  return (
    <section className="et-screen home-screen">
      
      <header className="home-header">
        <div className="brand-badge">
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round">
            <path d="M5 11a10 10 0 0 1 14 0" />
            <path d="M8.5 14.5a5 5 0 0 1 7 0" />
            <circle cx="12" cy="18" r="1.4" fill="#ffffff" stroke="none" />
          </svg>
        </div>
        <h1 className="brand-title">EchoTap</h1>
      </header>

     
      <main className="home-cards">
        <button
          type="button"
          className="mode-card learn"
          onClick={() => onNavigate('learn')}
        >
          <div className="mode-icon">
            <svg viewBox="0 0 64 64" width="68" height="68" fill="none">
              <path d="M8 16C16 14 26 16 32 20C38 16 48 14 56 16V48C48 46 38 48 32 52C26 48 16 46 8 48V16Z" fill="#3a6b4c" />
              <path d="M11 13C18 11 26 13 32 17C38 13 46 11 53 13V44C46 42 38 44 32 48C26 44 18 42 11 44V13Z" fill="#f5f5e8" stroke="#2c543b" strokeWidth="2.5" strokeLinejoin="round" />
              <line x1="32" y1="17" x2="32" y2="48" stroke="#2c543b" strokeWidth="2.5" />
              <path d="M16 22L26 24M16 30L26 32M48 22L38 24M48 30L38 32" stroke="#6c9478" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </div>
          <span className="mode-title">LEARN</span>
          <span className="mode-sub">Learn words with pictures</span>
        </button>

        <button
          type="button"
          className="mode-card express"
          onClick={() => onNavigate('express')}
        >
          <div className="mode-icon">
            <svg viewBox="0 0 64 64" width="68" height="68" fill="none">
              <path d="M26 26H50C53.3 26 56 28.7 56 32V44C56 47.3 53.3 50 50 50H46V56L38 50H26C22.7 50 20 47.3 20 44V32C20 28.7 22.7 26 26 26Z" fill="#5e87ad" stroke="#294c6e" strokeWidth="2.5" strokeLinejoin="round" />
              <path d="M14 14H40C43.3 14 46 16.7 46 20V32C46 35.3 43.3 38 40 38H26L18 44V38H14C10.7 38 8 35.3 8 32V20C8 16.7 10.7 14 14 14Z" fill="#ffffff" stroke="#294c6e" strokeWidth="2.5" strokeLinejoin="round" />
              <circle cx="19" cy="26" r="2.3" fill="#294c6e" />
              <circle cx="27" cy="26" r="2.3" fill="#294c6e" />
              <circle cx="35" cy="26" r="2.3" fill="#294c6e" />
            </svg>
          </div>
          <span className="mode-title">EXPRESS</span>
          <span className="mode-sub">Share needs and feelings</span>
        </button>

        <button type="button" className="mode-card stories" onClick={() => onNavigate('stories')}>
          <span className="story-thumbnail story-home-thumbnail" aria-hidden="true" />
          <span>
            <span className="mode-title">Social Stories</span>
            <span className="mode-sub">Practise everyday situations</span>
          </span>
        </button>
      </main>

     
      <footer className="home-footer">
        <button
          type="button"
          className="teacher-btn"
          onClick={() => onNavigate('pin')}
        >
          Teacher Controls
        </button>
        <p className="footer-note">Teacher review required</p>
      </footer>
    </section>
  );
}
