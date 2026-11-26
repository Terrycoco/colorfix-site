import { useEffect, useState } from 'react';
import {
  AdminButton,
  AdminField,
  AdminNotice,
  AdminStack,
  AdminToolbar,
} from '@components/AdminLayout';

const URL = '/api/v2/admin/mark/prompts.php';

async function requestPrompts(options) {
  const response = await fetch(URL, { credentials: 'include', ...options });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error || `Prompt request failed (${response.status}).`);
  }
  return payload;
}

/** Full-width prompt editor; the selector and editor are on the same screen. */
export default function MarkPromptPage({ copyPromptRef, savePromptRef, setPromptCanSave }) {
  const [prompts, setPrompts] = useState([]);
  const [key, setKey] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const selected = prompts.find(prompt => prompt.prompt_key === key);
  const dirty = Boolean(selected) && draft !== (selected.prompt_text ?? '');

  // The MARK header owns the button; this page owns the displayed prompt text.
  useEffect(() => {
    copyPromptRef.current = async () => {
      if (!selected) return;
      try {
        await navigator.clipboard.writeText(draft);
        setNotice('Prompt copied to clipboard.');
        setError('');
      } catch (failure) {
        setNotice('');
        setError('Could not copy prompt to clipboard.');
      }
    };
    return () => { copyPromptRef.current = null; };
  }, [copyPromptRef, selected, draft]);

  useEffect(() => {
    let cancelled = false;
    requestPrompts()
      .then(data => {
        if (cancelled) return;
        const items = data.items || [];
        setPrompts(items);
        const first = items.find(prompt => prompt.prompt_key === 'general') || items[0];
        if (first) {
          setKey(first.prompt_key);
          setDraft(first.prompt_text ?? '');
        }
      })
      .catch(failure => { if (!cancelled) setError(failure.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // Expose the editor's save operation and availability to the MARK header.
  useEffect(() => {
    savePromptRef.current = save;
    setPromptCanSave(dirty && !saving && Boolean(draft.trim()));
    return () => { savePromptRef.current = null; };
  }, [savePromptRef, setPromptCanSave, dirty, saving, draft, key]);

  function choose(nextKey) {
    if (dirty && !window.confirm('Discard your unsaved prompt changes?')) return;
    const prompt = prompts.find(item => item.prompt_key === nextKey);
    if (!prompt) return;
    setKey(prompt.prompt_key);
    setDraft(prompt.prompt_text ?? '');
    setError('');
    setNotice('');
  }

  async function save() {
    if (!dirty || saving || !draft.trim()) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const data = await requestPrompts({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt_key: key, prompt_text: draft }),
      });
      const updated = data.item;
      setPrompts(previous => previous.map(item => item.prompt_key === key ? updated : item));
      setDraft(updated.prompt_text ?? '');
      setNotice('Prompt saved. Future AI packages will use the updated instructions.');
    } catch (failure) {
      setError(failure.message || 'Could not save prompt.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminStack gap="md">
      {error && <AdminNotice variant="danger">{error}</AdminNotice>}
      {notice && <AdminNotice>{notice}</AdminNotice>}
      <AdminField label="AI Prompt">
        <select
          className="admin-field__control"
          value={key}
          disabled={loading || !prompts.length}
          onChange={event => choose(event.target.value)}
        >
          {!prompts.length && <option value="">{loading ? 'Loading prompts…' : 'No prompts found'}</option>}
          {prompts.map(prompt => (
            <option key={prompt.prompt_key} value={prompt.prompt_key}>
              {prompt.title || prompt.prompt_key}
            </option>
          ))}
        </select>
      </AdminField>
      {selected && (
        <>
          <div style={{ color: 'var(--admin-muted, #637083)', fontSize: '0.875rem' }}>
            Key: {selected.prompt_key} · Last updated: {selected.updated_at || 'Unknown'}
          </div>
          <AdminField label="Prompt text">
            <textarea
              className="admin-field__control admin-field__control--full"
              style={{ minHeight: '60vh', width: '100%', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
              value={draft}
              onChange={event => { setDraft(event.target.value); setNotice(''); }}
              spellCheck
            />
          </AdminField>
          <AdminToolbar>
            <AdminButton type="button" variant="secondary" disabled={!dirty || saving} onClick={() => setDraft(selected.prompt_text ?? '')}>
              Discard Changes
            </AdminButton>
            <span>{dirty ? 'Unsaved changes' : 'Saved'}</span>
          </AdminToolbar>
        </>
      )}
    </AdminStack>
  );
}
