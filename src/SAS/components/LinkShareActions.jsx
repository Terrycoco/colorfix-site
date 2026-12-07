import { useEffect, useState } from 'react';
import { BookOpen, Copy, MessageSquare, Play, QrCode, Share2 } from 'lucide-react';
import { openSmsComposer } from '../services/podShare';

const destinations = {
  playlist: { Icon: Play, label: 'Quick Play', description: 'Open playlist now', qrAlt: 'Playlist QR code' },
  article: { Icon: BookOpen, label: 'Open Article', description: 'Read it now', qrAlt: 'Article QR code' },
};

export default function LinkShareActions({ kind, title, url }) {
  const { Icon, label, description, qrAlt } = destinations[kind];
  const inputId = `sas-${kind}-url`;
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timeout);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setError('');
    } catch {
      setError('Copy failed. Select the URL below to copy manually.');
    }
  }

  async function share() {
    if (!navigator.share) {
      setError('Sharing unavailable here. Use Text or Copy Link.');
      return;
    }
    try {
      await navigator.share({ title, url });
      setError('');
    } catch (err) {
      if (err?.name !== 'AbortError') setError('Could not open share sheet.');
    }
  }

  return <>
    <div className="sas-share-options">
      <button type="button" disabled={!url} onClick={() => openSmsComposer(url)}><MessageSquare/><strong>Text</strong><small>Open SMS</small></button>
      <button type="button" disabled={!url} aria-pressed={showQr} onClick={() => setShowQr(value => !value)}><QrCode/><strong>QR Code</strong><small>Show to scan</small></button>
      <button type="button" disabled={!url} onClick={share}><Share2/><strong>Share</strong><small>AirDrop & more</small></button>
      <button type="button" disabled={!url} onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}><Icon/><strong>{label}</strong><small>{description}</small></button>
    </div>
    {showQr && <div className="sas-share-qr">
      <img src={`https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(url)}`} alt={qrAlt} onError={() => setError('QR code failed to load.')}/>
      <p>Have the recipient scan this code.</p>
    </div>}
    <label className="sas-share-url-label" htmlFor={inputId}>Share URL</label>
    <div className="sas-playlist-url-control">
      <button type="button" disabled={!url} onClick={copy}><Copy size={18}/><span>{copied ? 'Copied!' : 'Copy Link'}</span></button>
      <input id={inputId} type="text" readOnly value={url} title={url} onFocus={event => event.target.select()}/>
    </div>
    <span className="sas-playlist-copy-status" role="status">{copied ? 'Link copied to clipboard.' : ''}</span>
    {error && <div className="sas-photo-error" role="alert">{error}</div>}
  </>;
}
