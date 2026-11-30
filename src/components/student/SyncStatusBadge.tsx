import type { SyncStatus } from '../../services/librarySync';

interface Props {
  status: SyncStatus;
}

/** Small, calm status line for staff on the Home screen. No flashing or animation. */
export function SyncStatusBadge({ status: shown }: Props) {
  const version = shown.version !== null ? ` · v${shown.version}` : '';
  let text: string;
  let tone: 'ok' | 'info' | 'warn' = 'info';
  switch (shown.state) {
    case 'up-to-date':
      text = shown.version !== null ? `Cards up to date${version}` : 'No cards published yet';
      tone = shown.version !== null ? 'ok' : 'warn';
      break;
    case 'offline':
      text = `Offline · using saved cards${version}`;
      break;
    case 'downloading':
      text = shown.progress
        ? `Downloading new cards… ${shown.progress.done}/${shown.progress.total}`
        : 'Downloading new cards…';
      break;
    case 'empty':
      text = 'Cards not downloaded yet · connect to the internet once';
      tone = 'warn';
      break;
    default:
      text = 'Checking for new cards…';
  }

  return (
    <p className={`sync-status ${tone}`} role="status" aria-live="polite">
      {text}
    </p>
  );
}
