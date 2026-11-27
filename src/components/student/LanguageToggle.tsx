import type { Language } from '../../types/echotap';

interface Props {
  lang: Language;
  theme: 'green' | 'blue';
  onChange: (lang: Language) => void;
}

export function LanguageToggle({ lang, theme, onChange }: Props) {
  return (
    <div className={`lang-pill ${theme}`} role="group" aria-label="Language switcher">
      <button
        type="button"
        className={lang === 'bm' ? 'active' : ''}
        onClick={() => onChange('bm')}
      >
        Malay {lang === 'bm' && <span className="check">✓</span>}
      </button>
      <button
        type="button"
        className={lang === 'zh' ? 'active' : ''}
        onClick={() => onChange('zh')}
      >
        Chinese {lang === 'zh' && <span className="check">✓</span>}
      </button>
    </div>
  );
}