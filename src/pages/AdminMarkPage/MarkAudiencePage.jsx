import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdminButton,
  AdminField,
  AdminNotice,
  AdminSmartGrid,
  AdminStack,
  AdminWorkbenchDrawer,
  AdminToolbar,
} from '@components/AdminLayout';

const AUDIENCES_URL = '/api/v2/admin/mark/audiences.php';

const TEXT_FIELDS = [
  ['profile', 'Profile'],
  ['search_trigger', 'Search Trigger'],
  ['motivation', 'Motivation'],
  ['typical_searches', 'Typical Searches'],
  ['attention_hooks', 'What Attracts Them'],
  ['next_need', 'What They Need Next'],
  ['colorfix_opportunity', 'ColorFix Opportunity'],
];

async function requestAudiences(url, options) {
  const response = await fetch(url, { credentials: 'include', ...options });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error || `Audience request failed (${response.status}).`);
  }
  return payload;
}

function AudienceEditor({ audience, onSaved, onDeleted, close }) {
  const [draft, setDraft] = useState(() => ({ ...audience }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const update = (field, value) => setDraft(previous => ({ ...previous, [field]: value }));

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await requestAudiences(AUDIENCES_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      await onSaved();
      close();
    } catch (failure) {
      setError(failure.message || 'Could not save audience.');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!audience.id || saving || deleting) return;
    if (!window.confirm(`Delete audience "${audience.name}" permanently?`)) return;
    setDeleting(true);
    setError('');
    try {
      await requestAudiences(`${AUDIENCES_URL}?id=${encodeURIComponent(audience.id)}`, { method: 'DELETE' });
      await onDeleted();
      close();
    } catch (failure) {
      setError(failure.message || 'Could not delete audience.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <form onSubmit={save}>
      <AdminStack gap="md">
        {error && <AdminNotice variant="danger">{error}</AdminNotice>}
        <AdminField label="Audience name">
          <input
            className="admin-field__control admin-field__control--full"
            maxLength={100}
            required
            value={draft.name ?? ''}
            onChange={event => update('name', event.target.value)}
          />
        </AdminField>
        {TEXT_FIELDS.map(([key, label]) => (
          <AdminField key={key} label={label}>
            <textarea
              className="admin-field__control admin-field__control--full"
              rows={key === 'profile' ? 4 : 3}
              required={key === 'profile'}
              value={draft[key] ?? ''}
              onChange={event => update(key, event.target.value)}
            />
          </AdminField>
        ))}
        <label className="admin-field">
          <span className="admin-field__label">Active</span>
          <input
            type="checkbox"
            checked={Boolean(draft.is_active)}
            onChange={event => update('is_active', event.target.checked)}
          />
        </label>
        <AdminToolbar>
          <AdminButton type="submit" disabled={saving || deleting}>
            {saving ? 'Saving…' : audience.id ? 'Save Audience' : 'Create Audience'}
          </AdminButton>
          {audience.id ? (
            <AdminButton type="button" variant="danger" disabled={saving || deleting} onClick={remove}>
              {deleting ? 'Deleting…' : 'Delete'}
            </AdminButton>
          ) : null}
          <AdminButton type="button" variant="secondary" disabled={saving || deleting} onClick={close}>
            Cancel
          </AdminButton>
        </AdminToolbar>
      </AdminStack>
    </form>
  );
}

function audienceBrief(audience) {
  return TEXT_FIELDS
    .map(([field, label]) => audience[field] ? `${label}: ${audience[field]}` : '')
    .filter(Boolean)
    .join('\n\n');
}

/** MARK configuration: compact, readable audience grid and standard AdminLayout drawer. */
export default function MarkAudiencePage({ newAudienceRequest = 0 }) {
  const [audiences, setAudiences] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    const data = await requestAudiences(AUDIENCES_URL);
    setAudiences(data.items || []);
    setError('');
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    requestAudiences(AUDIENCES_URL)
      .then(data => { if (!cancelled) { setAudiences(data.items || []); setError(''); } })
      .catch(failure => { if (!cancelled) setError(failure.message || 'Could not load audiences.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (newAudienceRequest > 0) setCreating(true);
  }, [newAudienceRequest]);

  const columns = useMemo(() => [
    { key: 'name', label: 'Audience', sortable: true, render: item => <strong>{item.name}</strong> },
    {
      key: 'brief',
      label: 'AI Audience Brief',
      sortable: false,
      render: item => (
        <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.45 }}>
          {audienceBrief(item)}
        </div>
      ),
    },
    { key: 'is_active', label: 'Active', sortable: true, render: item => item.is_active ? 'Yes' : 'No' },
  ], []);

  return (
    <AdminStack gap="md">
      {error && <AdminNotice variant="danger">{error}</AdminNotice>}
      <AdminToolbar>
        <AdminButton type="button" variant="secondary" onClick={() => {
          setLoading(true);
          reload().catch(failure => setError(failure.message)).finally(() => setLoading(false));
        }} disabled={loading}>Refresh</AdminButton>
        <span>{loading ? 'Loading audiences…' : `${audiences.length} audiences · Double-click a row to edit`}</span>
      </AdminToolbar>
      {!loading && !error && audiences.length === 0 && <AdminNotice>No audiences found.</AdminNotice>}
      <AdminSmartGrid
        items={audiences}
        columns={columns}
        getRowKey={item => item.id}
        defaultSortKey="name"
        verticalAlign="top"
        ariaLabel="MARK audience definitions"
        drawer={{
          title: item => `Audience: ${item.name}`,
          width: 500,
          padded: true,
          render: ({ item, close }) => (
            <AudienceEditor key={item.id} audience={item} onSaved={reload} onDeleted={reload} close={close} />
          ),
        }}
      />
      <AdminWorkbenchDrawer
        open={creating}
        portal
        padded
        width={500}
        title="New Audience"
        closeLabel="Cancel"
        onClose={() => setCreating(false)}
      >
        <AudienceEditor
          key={newAudienceRequest}
          audience={{ name: '', profile: '', is_active: true }}
          onSaved={reload}
          onDeleted={reload}
          close={() => setCreating(false)}
        />
      </AdminWorkbenchDrawer>
    </AdminStack>
  );
}
