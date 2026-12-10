interface Props {
  onHome: () => void;
  iconOnly?: boolean;
}

export function HomeButton({ onHome, iconOnly = false }: Props) {
  return (
    <button
      type="button"
      className={iconOnly ? 'home-chip icon-only' : 'home-chip'}
      aria-label={iconOnly ? 'Home' : undefined}
      onClick={onHome}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none"
        stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 10.5L12 3l9 7.5" />
        <path d="M5 9.5V20h14V9.5" />
      </svg>
      {!iconOnly && <span>Home</span>}
    </button>
  );
}
