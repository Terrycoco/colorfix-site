import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdminButton,
  AdminField,
  AdminNotice,
  AdminPanel,
  AdminSearchField,
  AdminStack,
  AdminToolbar,
  AdminWorkbenchDrawer,
} from '@components/AdminLayout';
import PlaylistDropdown from '@components/PlaylistDropdown';

const EXPORT_URL = '/api/v2/admin/mark/export.php';
const SAVED_URL = '/api/v2/admin/mark/analysis.php';
const PLAYLISTS_URL = '/api/v2/admin/playlists/list.php';
const ARTICLES_URL = '/api/v2/admin/articles/list.php';
const CHANNELS = ['google', 'pinterest', 'youtube'];
const GAPS_ONLY = 'gaps_only';
const MODES = [
  { value: 'article', label: 'Article' },
  { value: 'playlist', label: 'Playlist' },
  { value: 'both', label: 'Article + Playlist' },
];
const positiveId = value => /^\d+$/.test(String(value).trim()) && Number(value) > 0;
const hasArticle = mode => mode !== 'playlist';
const hasPlaylist = mode => mode !== 'article';
const sortByHandle = (a, b) => String(a.handle || a.slug || a.title || a.name || '').localeCompare(String(b.handle || b.slug || b.title || b.name || ''), undefined, { sensitivity: 'base', numeric: true });
const format = value => value == null ? '' : Array.isArray(value) ? value.join(', ') : String(value);

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function validateImported(payload, selection) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('The AI response must be a JSON object.');
  }
  if (!Array.isArray(payload.assets)) throw new Error('Missing assets array. Use the JSON contract in PROMPT.md.');
  if (payload.source_mode && payload.source_mode !== selection.mode) {
    throw new Error('This response belongs to a different source mode.');
  }
  if (hasArticle(selection.mode) && Number(payload.article_id) !== Number(selection.articleId)) {
    throw new Error('Article ID does not match the selected asset.');
  }
  if (hasPlaylist(selection.mode) && Number(payload.playlist_id) !== Number(selection.playlistId)) {
    throw new Error('Playlist ID does not match the selected asset.');
  }
  if (payload.analysis_type && payload.analysis_type !== selection.analysisType) {
    throw new Error('This response belongs to a different analysis type.');
  }
  const gaps = selection.exportMode === GAPS_ONLY || payload.export_mode === GAPS_ONLY || Object.hasOwn(payload, 'gaps_revision');
  if (gaps && (payload.export_mode !== GAPS_ONLY || typeof payload.gaps_revision !== 'string')) {
    throw new Error('A Gaps Only import must include the export_mode and gaps_revision from its package.');
  }
  const allowed = new Set(selection.channels);
  for (const [index, asset] of payload.assets.entries()) {
    if (gaps && asset && Object.hasOwn(asset, 'existing_asset_index')) continue;
    if (!asset || typeof asset !== 'object' || !allowed.has(asset.destination)) {
      throw new Error(`Asset ${index + 1} has an invalid/unselected marketing destination.`);
    }
    if (!asset.dest_type || !asset.copy || typeof asset.copy !== 'object' || Array.isArray(asset.copy)) {
      throw new Error(`Asset ${index + 1} is missing a recipe/type or its copy fields.`);
    }
  }
  const analysis = { ...payload, source_mode: selection.mode };
  delete analysis.gapsProposal;
  return analysis;
}

async function postAnalysis(body) {
  const response = await fetch(SAVED_URL, {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) throw new Error(result.error || 'Could not save or validate MARK analysis.');
  return result;
}

/** Read mark_analysis.json from the AI return ZIP, without adding a JS dependency. */
async function readMarkAnalysisZip(file) {
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const u16 = pos => view.getUint16(pos, true);
  const u32 = pos => view.getUint32(pos, true);
  // Find the end-of-central-directory record. ZIP comments can be up to 65535 bytes.
  let end = -1;
  for (let pos = buffer.byteLength - 22; pos >= Math.max(0, buffer.byteLength - 65557); pos--) {
    if (u32(pos) === 0x06054b50 && pos + 22 + u16(pos + 20) === buffer.byteLength) {
      end = pos;
      break;
    }
  }
  if (end < 0) throw new Error('This is not a valid ZIP archive.');
  if (u16(end + 4) !== 0 || u16(end + 6) !== 0) throw new Error('Multi-disk ZIP files are not supported.');
  const entries = u16(end + 10);
  const centralStart = u32(end + 16);
  if (entries > 100 || centralStart >= end) throw new Error('Invalid ZIP directory.');
  let cursor = centralStart;
  for (let i = 0; i < entries; i++) {
    if (cursor + 46 > end || u32(cursor) !== 0x02014b50) throw new Error('Invalid ZIP entry.');
    const flags = u16(cursor + 8);
    const method = u16(cursor + 10);
    const compressedSize = u32(cursor + 20);
    const uncompressedSize = u32(cursor + 24);
    const nameLength = u16(cursor + 28);
    const extraLength = u16(cursor + 30);
    const commentLength = u16(cursor + 32);
    const localOffset = u32(cursor + 42);
    const entryEnd = cursor + 46 + nameLength + extraLength + commentLength;
    if (entryEnd > end) throw new Error('Invalid ZIP entry name.');
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor = entryEnd;
    if (name !== 'mark_analysis.json') continue;
    if (flags & 0x1) throw new Error('Encrypted ZIP files are not supported.');
    if (uncompressedSize > 5 * 1024 * 1024 || compressedSize > 5 * 1024 * 1024) {
      throw new Error('The analysis JSON exceeds the 5 MB import limit.');
    }
    if (localOffset + 30 > buffer.byteLength || u32(localOffset) !== 0x04034b50) {
      throw new Error('Invalid ZIP file entry offset.');
    }
    const payloadStart = localOffset + 30 + u16(localOffset + 26) + u16(localOffset + 28);
    if (payloadStart + compressedSize > buffer.byteLength) throw new Error('Truncated ZIP entry.');
    const compressed = bytes.subarray(payloadStart, payloadStart + compressedSize);
    let plain;
    if (method === 0) {
      plain = compressed;
    } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
      try {
        const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        plain = new Uint8Array(await new Response(stream).arrayBuffer());
      } catch {
        throw new Error('Could not decompress mark_analysis.json. Try a ZIP with no compression.');
      }
    } else {
      throw new Error('Unsupported ZIP compression method. Use standard ZIP or no compression.');
    }
    if (plain.byteLength !== uncompressedSize) throw new Error('ZIP entry size does not match.');
    return JSON.parse(decoder.decode(plain));
  }
  throw new Error('ZIP does not contain mark_analysis.json at its top level.');
}

/** Produce a single-file, uncompressed ZIP accepted by MARK's existing importer. */
function makeJsonZip(payload) {
  const encoder = new TextEncoder();
  const name = encoder.encode('mark_analysis.json');
  const content = encoder.encode(JSON.stringify(payload, null, 2) + '\n');
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let i = 0; i < 8; i++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    return c >>> 0;
  });
  let crc = 0xffffffff;
  for (const byte of content) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  crc = (crc ^ 0xffffffff) >>> 0;
  const local = new Uint8Array(30 + name.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint32(14, crc, true);
  lv.setUint32(18, content.length, true);
  lv.setUint32(22, content.length, true);
  lv.setUint16(26, name.length, true);
  local.set(name, 30);
  const central = new Uint8Array(46 + name.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint32(16, crc, true);
  cv.setUint32(20, content.length, true);
  cv.setUint32(24, content.length, true);
  cv.setUint16(28, name.length, true);
  central.set(name, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true);
  ev.setUint32(16, local.length + content.length, true);
  return new Blob([local, content, central, end], { type: 'application/zip' });
}

function ImportedAssetEditor({ asset, onApply, onClose }) {
  const [edit, setEdit] = useState(() => JSON.parse(JSON.stringify(asset)));
  const updateCopy = (key, value) => setEdit(prev => ({ ...prev, copy: { ...prev.copy, [key]: value } }));
  const update = (key, value) => setEdit(prev => ({ ...prev, [key]: value }));
  const [targetType, setTargetType] = useState(asset.link_target?.type || '');
  const copyKeys = [...new Set([...Object.keys(edit.copy || {}), ...(edit.destination === 'google' ? ['seo_title', 'meta_description'] : ['title', 'description'])])];
  return <form onSubmit={event => { event.preventDefault(); onApply(edit); }}>
    <AdminStack gap="md">
      <AdminField label="Marketing channel">
        <input className="admin-field__control admin-field__control--full" value={edit.destination || ''} readOnly />
      </AdminField>
      <AdminField label="Output type / Pin recipe">
        <input className="admin-field__control admin-field__control--full" value={edit.dest_type || ''} onChange={event => update('dest_type', event.target.value)} />
      </AdminField>
      {copyKeys.map(key => <AdminField key={key} label={key.replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase())}>
        {['description', 'meta_description'].includes(key) || String(edit.copy?.[key] ?? '').length > 100
          ? <textarea className="admin-field__control admin-field__control--full" rows={5} value={format(edit.copy?.[key])} onChange={event => updateCopy(key, event.target.value)} />
          : <input className="admin-field__control admin-field__control--full" value={format(edit.copy?.[key])} onChange={event => updateCopy(key, event.target.value)} />}
      </AdminField>)}
      <AdminField label="Primary audience ID">
        <input type="number" min="1" className="admin-field__control admin-field__control--full" value={edit.primary_audience_id ?? ''} onChange={event => update('primary_audience_id', event.target.value ? Number(event.target.value) : null)} />
      </AdminField>
      <AdminField label="Link target">
        <select className="admin-field__control" value={targetType} onChange={event => { setTargetType(event.target.value); update('link_target', event.target.value ? { type: event.target.value, id: null } : null); }}>
          <option value="">None</option><option value="article">Article</option><option value="playlist">Playlist</option>
        </select>
      </AdminField>
      {targetType && <AdminField label="Target ID">
        <input type="number" min="1" className="admin-field__control admin-field__control--full" value={edit.link_target?.id ?? ''} onChange={event => update('link_target', { type: targetType, id: event.target.value ? Number(event.target.value) : null })} />
      </AdminField>}
      <AdminToolbar>
        <AdminButton type="submit">Apply Changes</AdminButton>
        <AdminButton type="button" variant="secondary" onClick={onClose}>Cancel</AdminButton>
      </AdminToolbar>
    </AdminStack>
  </form>;
}

/** Search the already-loaded admin library, but retain the selected numeric ID. */
function AssetSearch({ label, items, selectedId, onSelect, getId, getLabel, getSearchText = getLabel, placeholder }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const selected = items.find(item => String(getId(item)) === String(selectedId));
  const selectedLabel = selected ? getLabel(selected) : '';
  const search = query.trim().toLocaleLowerCase();
  const matches = useMemo(() => {
    if (!search) return items.slice(0, 12);
    return items.filter(item => getSearchText(item).toLocaleLowerCase().includes(search)).slice(0, 12);
  }, [items, search, getSearchText]);

  const choose = item => {
    onSelect(String(getId(item)));
    setQuery('');
    setOpen(false);
    setHighlight(0);
  };

  return <AdminField label={label}>
    <div style={{ position: 'relative', width: 320, maxWidth: 'min(320px, 80vw)' }}
      onFocusCapture={() => { if (!open) { setQuery(''); setOpen(true); } }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={event => {
        if (event.key === 'Escape') { setOpen(false); }
        else if (event.key === 'ArrowDown' && open) { event.preventDefault(); setHighlight(i => Math.min(i + 1, matches.length - 1)); }
        else if (event.key === 'ArrowUp' && open) { event.preventDefault(); setHighlight(i => Math.max(i - 1, 0)); }
        else if (event.key === 'Enter' && open && matches[highlight]) { event.preventDefault(); choose(matches[highlight]); }
      }}
    >
      <AdminSearchField
        value={open ? query : selectedLabel}
        onChange={value => { setQuery(value); setHighlight(0); onSelect(''); setOpen(true); }}
        placeholder={placeholder}
      />
      <input type="hidden" value={selectedId} readOnly />
      {open && <div
        role="listbox"
        aria-label={`${label} matches`}
        style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100,
          maxHeight: 280, overflowY: 'auto', background: 'var(--admin-surface, #fff)',
          color: 'var(--admin-text, #222)', border: '1px solid #aaa', boxShadow: '0 5px 14px #0002' }}
      >
        {matches.length === 0
          ? <div style={{ padding: 10 }}>No matches</div>
          : matches.map((item, index) => <button
            key={getId(item)} type="button" role="option"
            aria-selected={index === highlight}
            onMouseDown={event => event.preventDefault()}
            onClick={() => choose(item)}
            style={{ display: 'block', textAlign: 'left', width: '100%', padding: '8px 10px',
              border: 0, cursor: 'pointer', background: index === highlight ? '#e7eef5' : 'transparent',
              color: '#222', whiteSpace: 'normal' }}
          >{getLabel(item)}</button>)}
      </div>}
    </div>
  </AdminField>;
}

/** One source selection, one AI package, one consolidated returned asset list. */
export default function MarkAnalysisPage({ active = true, draft, setDraft, saveActionRef, handoff }) {
  const [mode, setMode] = useState('playlist');
  const [analysisType, setAnalysisType] = useState('artwork');
  const [articleId, setArticleId] = useState('');
  const [playlistId, setPlaylistId] = useState('');
  const [playlists, setPlaylists] = useState([]);
  const [articles, setArticles] = useState([]);
  const [articleLoadError, setArticleLoadError] = useState('');
  const [playlistLoadError, setPlaylistLoadError] = useState('');
  const [channels, setChannels] = useState(['pinterest', 'youtube']);
  const [editingIndex, setEditingIndex] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportMode, setExportMode] = useState('full');
  const fileRef = useRef(null);
  const savedLoad = useRef(null);
  const allowedChannels = useMemo(() => CHANNELS.filter(ch => ch === 'pinterest' || (ch === 'google' && hasArticle(mode)) || (ch === 'youtube' && hasPlaylist(mode))), [mode]);
  const selectedChannels = channels.filter(ch => allowedChannels.includes(ch));
  const ready = (!hasArticle(mode) || positiveId(articleId)) && (!hasPlaylist(mode) || positiveId(playlistId)) && selectedChannels.length > 0;
  const chosen = { mode, articleId, playlistId, channels: selectedChannels, analysisType, exportMode };
  const selectionKey = JSON.stringify(chosen);
  const activeSelection = useRef(selectionKey);
  activeSelection.current = selectionKey;

  useEffect(() => {
    let active = true;
    fetch(PLAYLISTS_URL, { credentials: 'include' })
      .then(async response => {
        const json = await response.json();
        if (!response.ok) throw new Error('Could not load the playlist list.');
        return Array.isArray(json) ? json : json.items || json.playlists || json.data || [];
      })
      .then(items => { if (active) setPlaylists(Array.isArray(items) ? [...items].sort(sortByHandle) : []); })
      .catch(() => { if (active) setPlaylistLoadError('Could not load playlists.'); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    // The authenticated ARTICLES endpoint includes drafts; the public endpoint does not.
    // Fetch pages in case the article library exceeds a single response.
    async function loadArticles() {
      try {
        const all = [];
        const limit = 100;
        for (let offset = 0; offset < 10000; offset += limit) {
          const response = await fetch(`${ARTICLES_URL}?limit=${limit}&offset=${offset}`, { credentials: 'include' });
          const data = await response.json();
          if (!response.ok || data?.ok === false || !Array.isArray(data?.items)) {
            throw new Error(data?.error || 'Could not load articles.');
          }
          all.push(...data.items);
          if (data.items.length < limit) break;
        }
        if (active) setArticles(all.sort(sortByHandle));
      } catch (failure) {
        if (active) setArticleLoadError(failure.message || 'Could not load articles.');
      }
    }
    loadArticles();
    return () => { active = false; };
  }, []);

  // Reopen the last saved analysis when its source selection is complete.
  // Changing selection clears the local draft; import always replaces it locally.
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    savedLoad.current = controller;
    const params = new URLSearchParams({ analysis_type: analysisType, source_mode: mode });
    if (hasArticle(mode)) params.set('article_id', articleId);
    if (hasPlaylist(mode)) params.set('playlist_id', playlistId);
    fetch(`${SAVED_URL}?${params}`, { credentials: 'include', signal: controller.signal })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) throw new Error(data.error || 'Could not load saved MARK analysis.');
        return data;
      })
      .then(data => {
        if (controller.signal.aborted) return;
        if (data.item) {
          setDraft(data.item);
          setNotice('Previously saved marketing analysis loaded.');
        }
      })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [analysisType, mode, articleId, playlistId]);

  async function saveAnalysis() {
    if (!draft || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const proposal = draft.gapsProposal;
      const result = await postAnalysis({ ...(proposal || draft), analysis_type: analysisType });
      if (proposal) setDraft(result.item);
      setNotice(proposal ? 'Missing copy saved to MARK.' : `${draft.assets.length} marketing recommendations saved to MARK.`);
    } catch (failure) {
      setError(failure.message || 'Save failed. Your imported analysis is still in the editor.');
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (saveActionRef) saveActionRef.current = saveAnalysis;
    return () => { if (saveActionRef) saveActionRef.current = null; };
  });

  function changeMode(nextMode) {
    setMode(nextMode);
    setChannels(CHANNELS.filter(ch => ch === 'pinterest' || (ch === 'google' && hasArticle(nextMode)) || (ch === 'youtube' && hasPlaylist(nextMode))));
    setDraft(null);
    setEditingIndex(null);
    setError('');
    setNotice('');
  }

  function toggleChannel(channel) {
    setChannels(current => current.includes(channel) ? current.filter(item => item !== channel) : [...current, channel]);
    setDraft(null);
  }

  const exportPackage = useCallback(async (selection, signal) => {
    const params = new URLSearchParams({ analysis_type: selection.analysisType, source_mode: selection.mode, channels: selection.channels.join(',') });
    if (hasArticle(selection.mode)) params.set('article_id', selection.articleId);
    if (hasPlaylist(selection.mode)) params.set('playlist_id', selection.playlistId);
    if (selection.exportMode === GAPS_ONLY) params.set('export_mode', GAPS_ONLY);
    setExporting(true);
    setExportError('');
    setNotice('');
    try {
      const response = await fetch(`${EXPORT_URL}?${params.toString()}`, { credentials: 'include', signal });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        const fallback = response.status === 401
          ? 'Your admin session expired. Sign in again, then retry the export.'
          : `MARK could not export the AI package (HTTP ${response.status}).`;
        throw new Error(result?.error || fallback);
      }
      if (response.redirected || !/^application\/zip(?:;|$)/i.test(response.headers.get('Content-Type') || '')) {
        throw new Error('The server did not return an AI ZIP. Check your admin session and retry.');
      }
      const blob = await response.blob();
      if (signal?.aborted) return;
      if (blob.size === 0) throw new Error('MARK returned an empty AI ZIP. Retry the export.');
      const filename = response.headers.get('Content-Disposition')?.match(/filename="([^"]+\.zip)"/i)?.[1];
      downloadBlob(blob, filename || 'mark-ai-package.zip');
      setNotice('AI package downloaded. It contains the prompt, saved source content, and supporting images.');
    } catch (failure) {
      if (!signal?.aborted) setExportError(failure instanceof TypeError ? 'Could not reach MARK to download the ZIP. Check your connection and retry.' : failure.message);
    } finally {
      if (!signal?.aborted) setExporting(false);
    }
  }, []);

  useEffect(() => {
    if (!handoff) return;
    const controller = new AbortController();
    setExporting(!handoff.selection);
    setExportError('');
    const settings = handoff.selection
      ? Promise.resolve({ ...handoff.selection, channels: CHANNELS.filter(channel =>
          channel === 'pinterest' || (channel === 'google' && hasArticle(handoff.selection.source_mode)) ||
          (channel === 'youtube' && hasPlaylist(handoff.selection.source_mode))) })
      : fetch(`${SAVED_URL}?article_handoff=${encodeURIComponent(handoff.articleId)}`, { credentials: 'include', signal: controller.signal })
          .then(async response => {
            const result = await response.json();
            if (!response.ok || !result.ok) throw new Error(result.error || 'Could not prepare the MARK handoff.');
            return result.item;
          });
    settings.then(async item => {
        if (controller.signal.aborted) return;
        const selection = {
          mode: item.source_mode, articleId: item.article_id ? String(item.article_id) : '', playlistId: item.playlist_id ? String(item.playlist_id) : '',
          analysisType: item.analysis_type, channels: item.channels, exportMode: handoff.exportMode,
        };
        if (item.article_title) {
          setArticles(current => current.some(article => Number(article.id) === Number(item.article_id))
            ? current : [...current, { id: item.article_id, title: item.article_title }]);
        }
        if (item.playlist_title) {
          setPlaylists(current => current.some(playlist => Number(playlist.playlist_id ?? playlist.id) === Number(item.playlist_id))
            ? current : [...current, { playlist_id: item.playlist_id, title: item.playlist_title }]);
        }
        setMode(selection.mode);
        setArticleId(selection.articleId);
        setPlaylistId(selection.playlistId);
        setAnalysisType(selection.analysisType);
        setChannels(selection.channels);
        setExportMode(selection.exportMode);
        setDraft(null);
        if (!handoff.selection) await exportPackage(selection, controller.signal);
      })
      .catch(failure => {
        if (controller.signal.aborted) return;
        setExportError(failure.message || 'The article was saved, but MARK could not prepare the handoff.');
        setExporting(false);
      });
    return () => controller.abort();
  }, [handoff, exportPackage, setDraft]);

  async function importAnalysis(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    savedLoad.current?.abort();
    try {
      const isZip = /\.zip$/i.test(file.name);
      const isJson = /\.json$/i.test(file.name);
      if (!isZip && !isJson) throw new Error('Choose a ZIP containing mark_analysis.json, or a JSON file.');
      const imported = isZip ? await readMarkAnalysisZip(file) : JSON.parse(await file.text());
      const payload = validateImported(imported, chosen);
      const proposal = payload.export_mode === GAPS_ONLY ? { ...payload, analysis_type: analysisType } : null;
      if (proposal) delete proposal.action;
      const result = proposal ? await postAnalysis({ ...proposal, action: 'preview' }) : null;
      if (activeSelection.current !== selectionKey) return;
      setDraft(proposal ? { ...result.item, gapsProposal: proposal } : payload);
      setEditingIndex(null);
      setError('');
      setNotice(proposal
        ? 'Gaps Only import validated. Review the combined copy and use SAVE to keep the additions.'
        : `${payload.assets.length} proposed marketing assets imported for review. Use SAVE in the green bar to keep them in MARK; nothing has been sent to CHEF.`);
    } catch (failure) {
      setError(failure.message || 'Could not import AI analysis.');
      setNotice('');
    }
  }

  function downloadCorrectedZip() {
    if (!draft) return;
    downloadBlob(makeJsonZip(draft), 'MARK_Analysis_Corrected.zip');
    setNotice('Corrected JSON exported as ZIP. Nothing has been saved to MARK or CHEF.');
  }

  return <AdminStack gap="md">
    <AdminPanel title="Select asset" meta="Prepare AI marketing analysis">
      <AdminStack gap="md">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'end' }}>
          <AdminField label="Source type">
            <select className="admin-field__control" value={mode} onChange={event => changeMode(event.target.value)}>
              {MODES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </AdminField>
          <AdminField label="Analysis type">
            <select className="admin-field__control" value={analysisType} onChange={event => { setAnalysisType(event.target.value); setDraft(null); }}>
              <option value="artwork">Artwork</option>
              <option value="makeover">Makeover</option>
              <option value="teaching">Teaching</option>
            </select>
          </AdminField>
          <AdminField label="Export mode">
            <select className="admin-field__control" value={exportMode} onChange={event => setExportMode(event.target.value)}>
              <option value="full">Full</option>
              <option value={GAPS_ONLY}>Gaps Only</option>
            </select>
          </AdminField>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'end' }}>
          {hasArticle(mode) && <AssetSearch
            label="Article" items={articles} selectedId={articleId}
            onSelect={id => { setArticleId(id); setDraft(null); }}
            getId={article => article.id ?? article.article_id}
            getLabel={article => article.handle || article.title || article.slug || 'Untitled'}
            getSearchText={article => [article.handle, article.title, article.slug].filter(Boolean).join(' ')}
            placeholder="Search articles (e.g. Ingres)..."
          />}
          {hasPlaylist(mode) && <PlaylistDropdown
            playlists={playlists} selectedId={playlistId}
            onSelect={id => { setPlaylistId(id); setDraft(null); }}
          />}

        </div>
        <div>
          <strong>Marketing destinations</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, marginTop: 6 }}>
            {allowedChannels.map(channel => <label key={channel} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={selectedChannels.includes(channel)} onChange={() => toggleChannel(channel)} />
              {channel === 'google' ? 'Google' : channel === 'pinterest' ? 'Pinterest' : 'YouTube'}
            </label>)}
          </div>
        </div>
        <AdminToolbar>
          <AdminButton type="button" disabled={!ready || exporting} onClick={() => exportPackage(chosen)}>
            {exporting ? 'Preparing AI Package…' : 'Export AI Package'}
          </AdminButton>
          <AdminButton type="button" variant="secondary" disabled={!ready} onClick={() => fileRef.current?.click()}>Import AI ZIP</AdminButton>
          <input ref={fileRef} hidden type="file" accept=".zip,.json,application/zip,application/x-zip-compressed,application/json" onChange={importAnalysis} />
        </AdminToolbar>
        {exportError && <AdminNotice variant="danger">{exportError}</AdminNotice>}
      </AdminStack>
    </AdminPanel>
    {hasArticle(mode) && articleLoadError && <AdminNotice variant="danger">{articleLoadError}</AdminNotice>}
    {hasPlaylist(mode) && playlistLoadError && <AdminNotice variant="danger">{playlistLoadError}</AdminNotice>}
    {error && <AdminNotice variant="danger">{error}</AdminNotice>}
    {notice && <AdminNotice>{notice}</AdminNotice>}
    {draft && <AdminPanel title="AI recommendations" meta={`${draft.assets.length} proposed assets — read-only review`}>
      {!draft.gapsProposal && <AdminToolbar>
        <span>Double-click any row to edit the copy in the right-hand drawer.</span>
        <AdminButton type="button" variant="secondary" onClick={downloadCorrectedZip}>Download Corrected ZIP</AdminButton>
      </AdminToolbar>}
      <div style={{ overflowX: 'auto' }}>
        <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
          <thead><tr>
            <th style={{ width: '22%', textAlign: 'left' }}>Title</th>
            <th style={{ width: '32%', textAlign: 'left' }}>Description</th>
            <th style={{ width: '13%', textAlign: 'left' }}>Type</th>
            <th style={{ width: '13%', textAlign: 'left' }}>Source</th>
            <th style={{ width: '11%', textAlign: 'left' }}>Channel</th>
            <th style={{ width: '9%', textAlign: 'left' }}>Audience</th>
          </tr></thead>
          <tbody>{draft.assets.map((asset, index) => <tr key={index}
            onDoubleClick={draft.gapsProposal ? undefined : () => setEditingIndex(index)}
            title={draft.gapsProposal ? undefined : 'Double-click to edit'}
            style={draft.gapsProposal ? undefined : { cursor: 'pointer' }}>
            <td style={{ verticalAlign: 'top', padding: 8, overflowWrap: 'anywhere' }}>{format(asset.copy?.title || asset.copy?.seo_title)}</td>
            <td style={{ verticalAlign: 'top', padding: 8, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{format(asset.copy?.description || asset.copy?.meta_description)}</td>
            <td style={{ verticalAlign: 'top', padding: 8 }}>{format(asset.dest_type)}</td>
            <td style={{ verticalAlign: 'top', padding: 8 }}>{format(asset.source_type)} #{format(asset.source_item_id ?? asset.source_id)}</td>
            <td style={{ verticalAlign: 'top', padding: 8 }}>{format(asset.destination)}</td>
            <td style={{ verticalAlign: 'top', padding: 8 }}>{format(asset.primary_audience_id)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {draft.validation_issues?.length > 0 && <AdminNotice variant="warning">AI notes: {draft.validation_issues.map(issue => format(issue)).join('; ')}</AdminNotice>}
      <AdminWorkbenchDrawer
        open={active && editingIndex !== null}
        portal padded width={560}
        title={editingIndex !== null ? `Edit ${draft.assets[editingIndex]?.destination || ''} copy` : 'Edit copy'}
        closeLabel="Cancel"
        onClose={() => setEditingIndex(null)}
      >
        {editingIndex !== null && <ImportedAssetEditor
          key={editingIndex}
          asset={draft.assets[editingIndex]}
          onClose={() => setEditingIndex(null)}
          onApply={asset => {
            setDraft(previous => ({ ...previous, assets: previous.assets.map((existing, i) => i === editingIndex ? asset : existing) }));
            setEditingIndex(null);
            setNotice('Edit applied to imported review. Use SAVE in the green bar to retain your changes.');
          }}
        />}
      </AdminWorkbenchDrawer>
    </AdminPanel>}
  </AdminStack>;
}
