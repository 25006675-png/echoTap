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
        aria-pressed={lang === 'bm'}
        onClick={() => onChange('bm')}
      >
        Malay
      </button>
      <button
        type="button"
        aria-pressed={lang === 'zh'}
        onClick={() => onChange('zh')}
      >
        Chinese
      </button>
    </div>
  );
}
