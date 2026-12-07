import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext, DragOverlay, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor,
} from '@dnd-kit/core';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { API_FOLDER } from '@helpers/config';
import { fetchHomeTileOrder, homeTileKey, orderHomeTiles } from '@helpers/homeTileOrder';
import { mergeWithInserts } from '@helpers/mergeHelper';
import HomeMasonry from '@pages/HomePage/HomeMasonry';
import './home-layout.css';

function titleFor(item) {
  return item.display || item.title || item.handle || item.name || 'Untitled tile';
}

function TileControls({ tileKey, title, index, count, disabled, onMove }) {
  const { attributes, listeners, setNodeRef: setHandleRef } = useDraggable({ id: tileKey, disabled });
  const { isOver, setNodeRef: setTargetRef } = useDroppable({ id: tileKey, disabled });
  return (
    <div
      ref={setTargetRef}
      className={`home-layout-tile-controls${isOver ? ' home-layout-tile-controls--over' : ''}`}
    >
      <div className="home-layout-tile-controls__buttons">
        <button
          type="button" ref={setHandleRef} {...attributes} {...listeners}
          aria-label={`Drag ${title}`} className="home-layout-tile-controls__handle"
          tabIndex={-1} disabled={disabled}
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
        <button
          type="button" aria-label={`Move ${title} earlier`}
          disabled={disabled || index === 0} onClick={() => onMove(index, index - 1)}
        >
          <ArrowUp size={16} aria-hidden="true" />
        </button>
        <button
          type="button" aria-label={`Move ${title} later`}
          disabled={disabled || index === count - 1} onClick={() => onMove(index, index + 1)}
        >
          <ArrowDown size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export default function AdminHomeLayoutPage() {
  const [payload, setPayload] = useState(null);
  const [saved, setSaved] = useState([]);
  const [draft, setDraft] = useState([]);
  const [dragged, setDragged] = useState(null);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 1000px)').matches);
  const pointer = useSensor(PointerSensor, { activationConstraint: { distance: 6 } });

  useEffect(() => {
    const query = window.matchMedia('(max-width: 1000px)');
    const onChange = event => setMobile(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const loadTiles = async () => {
      const response = await fetch(`${API_FOLDER}/v2/front-page.php?variant=admin`, { cache: 'no-store', signal });
      const data = await response.json();
      if (!response.ok || !data?.success) throw new Error('Unable to load homepage tiles.');
      return data;
    };

    Promise.all([loadTiles(), fetchHomeTileOrder(API_FOLDER, signal)])
      .then(([data, order]) => {
        if (signal.aborted) return;
        setPayload(data);
        setSaved(order);
        setDraft(order);
      })
      .catch(error => {
        if (!signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, []);

  const items = useMemo(() => (
    orderHomeTiles(mergeWithInserts(payload?.results, payload?.inserts), draft)
  ), [payload, draft]);
  const tiles = useMemo(() => new Map(items.flatMap(item => {
    const key = homeTileKey(item);
    return key ? [[key, item]] : [];
  })), [items]);
  const keys = [...tiles.keys()];
  const changed = draft.length !== saved.length || draft.some((key, index) => key !== saved[index]);

  function move(from, to) {
    if (pending.current || from < 0 || to < 0 || to >= keys.length || from === to) return;
    const next = [...keys];
    const [key] = next.splice(from, 1);
    next.splice(to, 0, key);
    setDraft(next);
    setNotice(`${titleFor(tiles.get(key))} moved to position ${to + 1}.`);
  }

  async function save() {
    if (!changed || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`${API_FOLDER}/v2/admin/front-page-order.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: draft }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'Unable to save the homepage order.');
      setSaved(draft);
      setNotice('Homepage order saved.');
    } catch (error) {
      setError(error.message);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <section className="home-layout">
      <header className="home-layout__header">
        <h1>Home Layout</h1>
        <p>Drag tiles onto one another or use the arrows to move them earlier or later. The page places each tile in the shortest column and keeps the playlist group on the right.</p>
        {payload && (
          <div className="home-layout__actions">
            <button type="button" onClick={save} disabled={!changed || saving}>
              {saving ? 'Saving…' : 'Save order'}
            </button>
            <button type="button" disabled={!changed || saving} onClick={() => { setDraft(saved); setNotice(''); }}>
              Discard changes
            </button>
            <button type="button" disabled={!draft.length || saving} onClick={() => { setDraft([]); setNotice('Default order restored in preview.'); }}>
              Use default order
            </button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <p role="status">{!payload && !error ? 'Loading homepage tiles…' : notice}</p>
      </header>
      {payload && (
        <DndContext
          sensors={[pointer]}
          collisionDetection={pointerWithin}
          onDragStart={({ active }) => setDragged(active.id)}
          onDragCancel={() => setDragged(null)}
          onDragEnd={({ active, over }) => {
            setDragged(null);
            if (over) move(keys.indexOf(active.id), keys.indexOf(over.id));
          }}
        >
          <HomeMasonry
            items={items}
            playlistItem={payload.frontPageRailItem}
            isMobile={mobile}
            renderTileControls={item => {
              const key = homeTileKey(item);
              return key && (
                <TileControls tileKey={key} title={titleFor(item)} index={keys.indexOf(key)}
                  count={keys.length} disabled={saving} onMove={move} />
              );
            }}
          />
          <DragOverlay dropAnimation={null}>
            {dragged && <div className="home-layout__drag-label">{titleFor(tiles.get(dragged))}</div>}
          </DragOverlay>
        </DndContext>
      )}
    </section>
  );
}
