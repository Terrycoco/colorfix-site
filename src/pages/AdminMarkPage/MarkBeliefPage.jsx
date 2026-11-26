import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdminButton,
  AdminField,
  AdminNotice,
  AdminSmartGrid,
  AdminStack,
  AdminToolbar,
  AdminWorkbenchDrawer,
} from '@components/AdminLayout';

const URL = '/api/v2/admin/mark/beliefs.php';

async function requestBeliefs(url = URL, options = {}) {
  const response = await fetch(url, { credentials: 'include', ...options });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok) throw new Error(data?.error || `Beliefs request failed (${response.status}).`);
  return data;
}

function BeliefEditor({ belief, onChanged, close }) {
  const [draft, setDraft] = useState({ ...belief });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await requestBeliefs(URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      await onChanged();
      close();
    } catch (failure) {
      setError(failure.message || 'Could not save belief.');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!belief.id || busy || !window.confirm('Delete this belief permanently?')) return;
    setBusy(true);
    setError('');
    try {
      await requestBeliefs(`${URL}?id=${encodeURIComponent(belief.id)}`, { method: 'DELETE' });
      await onChanged();
      close();
    } catch (failure) {
      setError(failure.message || 'Could not delete belief.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save}>
      <AdminStack gap="md">
        {error && <AdminNotice variant="danger">{error}</AdminNotice>}
        <AdminField label="Common homeowner belief">
          <textarea
            className="admin-field__control admin-field__control--full"
            rows={3}
            maxLength={255}
            required
            autoFocus
            value={draft.belief ?? ''}
            onChange={event => setDraft(previous => ({ ...previous, belief: event.target.value }))}
          />
        </AdminField>
        <label className="admin-field">
          <span className="admin-field__label">Active</span>
          <input
            type="checkbox"
            checked={Boolean(draft.is_active)}
            onChange={event => setDraft(previous => ({ ...previous, is_active: event.target.checked }))}
          />
        </label>
        <AdminToolbar>
          <AdminButton type="submit" disabled={busy || !draft.belief?.trim()}>
            {busy ? 'Saving…' : 'Save'}
          </AdminButton>
          {belief.id && (
            <AdminButton type="button" variant="danger" disabled={busy} onClick={remove}>Delete</AdminButton>
          )}
          <AdminButton type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</AdminButton>
        </AdminToolbar>
      </AdminStack>
    </form>
  );
}

/** One-line-per-belief grid, editable through AdminLayout's standard drawer. */
export default function MarkBeliefPage({ newBeliefRequest = 0 }) {
  const [beliefs, setBeliefs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    const data = await requestBeliefs();
    setBeliefs(data.items || []);
    setError('');
  }, []);

  useEffect(() => {
    let cancelled = false;
    requestBeliefs()
      .then(data => { if (!cancelled) { setBeliefs(data.items || []); setError(''); } })
      .catch(failure => { if (!cancelled) setError(failure.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (newBeliefRequest > 0) setCreating(true);
  }, [newBeliefRequest]);

  const columns = useMemo(() => [
    { key: 'id', label: 'ID', sortable: true, render: item => item.id },
    { key: 'belief', label: 'Common Belief', sortable: true, render: item => (
      <div style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{item.belief}</div>
    ) },
    { key: 'is_active', label: 'Active', sortable: true, render: item => item.is_active ? 'Yes' : 'No' },
  ], []);

  return (
    <AdminStack gap="md">
      {error && <AdminNotice variant="danger">{error}</AdminNotice>}
      <AdminToolbar>
        <AdminButton type="button" variant="secondary" disabled={loading} onClick={() => {
          setLoading(true);
          reload().catch(failure => setError(failure.message)).finally(() => setLoading(false));
        }}>Refresh</AdminButton>
        <span>{loading ? 'Loading beliefs…' : `${beliefs.length} beliefs · Double-click a row to edit`}</span>
      </AdminToolbar>
      <AdminSmartGrid
        items={beliefs}
        columns={columns}
        getRowKey={item => item.id}
        defaultSortKey="id"
        verticalAlign="top"
        ariaLabel="MARK common homeowner beliefs"
        drawer={{
          title: item => `Belief #${item.id}`,
          width: 500,
          padded: true,
          render: ({ item, close }) => (
            <BeliefEditor key={item.id} belief={item} onChanged={reload} close={close} />
          ),
        }}
      />
      <AdminWorkbenchDrawer
        open={creating}
        portal
        padded
        width={500}
        title="New Belief"
        closeLabel="Cancel"
        onClose={() => setCreating(false)}
      >
        <BeliefEditor
          key={newBeliefRequest}
          belief={{ belief: '', is_active: true }}
          onChanged={reload}
          close={() => setCreating(false)}
        />
      </AdminWorkbenchDrawer>
    </AdminStack>
  );
}
