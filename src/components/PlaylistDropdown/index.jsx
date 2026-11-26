import { useEffect, useMemo, useState } from 'react';
import { AdminField, AdminSearchField } from '@components/AdminLayout';

const PLAYLISTS_URL = '/api/v2/admin/playlists/list.php';
const getPlaylistId = playlist => playlist.playlist_id ?? playlist.id;
const getPlaylistLabel = playlist => playlist.title || playlist.handle || 'Untitled';
const getPlaylistSearch = playlist => [playlist.handle, playlist.title].filter(Boolean).join(' ');
const sortByHandle = (a, b) => String(a.handle || a.slug || a.title || a.name || '')
  .localeCompare(String(b.handle || b.slug || b.title || b.name || ''), undefined, { sensitivity: 'base', numeric: true });

/**
 * Shared controlled playlist picker, extracted from MARK's AssetSearch.
 *
 * selectedId: playlist ID or empty string
 * onSelect: (playlistId: string, playlistObject: object|null) => void
 * playlists: optional already-loaded array. Omit to fetch the PLAYLISTS admin list.
 * label / placeholder: optional display settings.
 *
 * Selection is committed only by click or Enter. Editing the input clears
 * the previously selected ID, just as MARK's original control did.
 */
export default function PlaylistDropdown({
  selectedId = '', onSelect, playlists, label = 'Playlist',
  placeholder = 'Search playlists (e.g. Ingres)...',
  disabled = false,
}) {
  const [loaded, setLoaded] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);

  useEffect(() => {
    if (Array.isArray(playlists)) return;
    const controller = new AbortController();
    fetch(PLAYLISTS_URL, { credentials: 'include', signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok || data?.ok === false) throw new Error(data?.error || 'Could not load playlists.');
        return Array.isArray(data) ? data : data.items || data.playlists || data.data || [];
      })
      .then(items => { if (!controller.signal.aborted) setLoaded(Array.isArray(items) ? [...items].sort(sortByHandle) : []); })
      .catch(error => { if (!controller.signal.aborted) setLoadError(error.message || 'Could not load playlists.'); });
    return () => controller.abort();
  }, [playlists]);

  const items = Array.isArray(playlists) ? playlists : loaded;
  const selected = items.find(item => String(getPlaylistId(item)) === String(selectedId));
  const selectedLabel = selected ? getPlaylistLabel(selected) : '';
  const search = query.trim().toLocaleLowerCase();
  const matches = useMemo(() => {
    if (!search) return items.slice(0, 12);
    return items.filter(item => getPlaylistSearch(item).toLocaleLowerCase().includes(search)).slice(0, 12);
  }, [items, search]);

  const choose = item => {
    onSelect?.(String(getPlaylistId(item)), item);
    setQuery(''); setOpen(false); setHighlight(0);
  };

  return <AdminField label={label}>
    <div style={{ position: 'relative', width: 320, maxWidth: 'min(320px, 80vw)' }}
      onFocusCapture={() => { if (!disabled && !open) { setQuery(''); setOpen(true); } }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={event => {
        if (event.key === 'Escape') setOpen(false);
        else if (event.key === 'ArrowDown' && open) { event.preventDefault(); setHighlight(i => Math.min(i + 1, Math.max(0, matches.length - 1))); }
        else if (event.key === 'ArrowUp' && open) { event.preventDefault(); setHighlight(i => Math.max(i - 1, 0)); }
        else if (event.key === 'Enter' && open && matches[highlight]) { event.preventDefault(); choose(matches[highlight]); }
      }}
    >
      <AdminSearchField
        value={open ? query : selectedLabel}
        onChange={value => { setQuery(value); setHighlight(0); onSelect?.('', null); setOpen(true); }}
        placeholder={placeholder}
        disabled={disabled}
      />
      <input type="hidden" value={selectedId} readOnly />
      {open && !disabled && <div
        role="listbox" aria-label={`${label} matches`}
        style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100,
          maxHeight: 280, overflowY: 'auto', background: 'var(--admin-surface, #fff)',
          color: 'var(--admin-text, #222)', border: '1px solid #aaa', boxShadow: '0 5px 14px #0002' }}
      >
        {loadError && !Array.isArray(playlists)
          ? <div style={{ padding: 10 }} role="alert">{loadError}</div>
          : matches.length === 0
            ? <div style={{ padding: 10 }}>No matches</div>
            : matches.map((item, index) => <button
              key={getPlaylistId(item)} type="button" role="option"
              aria-selected={index === highlight}
              onMouseDown={event => event.preventDefault()}
              onClick={() => choose(item)}
              style={{ display: 'block', textAlign: 'left', width: '100%', padding: '8px 10px',
                border: 0, cursor: 'pointer', background: index === highlight ? '#e7eef5' : 'transparent',
                color: '#222', whiteSpace: 'normal' }}
            >{getPlaylistLabel(item)}</button>)}
      </div>}
    </div>
  </AdminField>;
}
