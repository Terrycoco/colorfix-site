import { useLayoutEffect, useMemo, useRef } from 'react';

import GalleryItem from '@components/Gallery/GalleryItem';
import { renderContent } from '@components/Gallery/Gallery';
import './home-masonry.css';

const isPlaylistRail = (item) =>
  String(item?.item_type || '').toLowerCase() === 'front-page-playlist-set';

export default function HomeMasonry({
  items = [],
  playlistItem = null,
  isMobile = false,
  renderTileControls,
}) {
  const gridRef = useRef(null);
  const columnCount = isMobile ? 2 : 4;

  const { cards, railIndex } = useMemo(() => {
    const cards = (Array.isArray(items) ? items : []).filter(item => !isPlaylistRail(item));
    const railIndex = playlistItem ? Math.min(columnCount - 1, cards.length) : -1;
    if (playlistItem) cards.splice(railIndex, 0, playlistItem);
    return { cards, railIndex };
  }, [items, playlistItem, columnCount]);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    const tiles = Array.from(grid.children);
    const rowGap = isMobile ? 10 : 16;

    const layout = () => {
      // Measure every card at its current column width before choosing positions.
      // A featured article can grow after the first layout and change every
      // subsequent placement.
      const heights = tiles.map(tile => tile.getBoundingClientRect().height);
      const columnEnds = Array(columnCount).fill(0);

      tiles.forEach((tile, index) => {
        const column = index === railIndex
          ? railIndex
          : columnEnds.indexOf(Math.min(...columnEnds));
        const height = heights[index];
        tile.style.setProperty('--home-column', column);
        tile.style.top = `${columnEnds[column]}px`;
        if (height > 0) columnEnds[column] += height + rowGap;
      });

      grid.style.height = `${Math.max(0, Math.max(...columnEnds) - rowGap)}px`;
      grid.classList.add('home-masonry__grid--positioned');
    };

    layout();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(layout);
      tiles.forEach(tile => observer.observe(tile));
      return () => observer.disconnect();
    }

    const observer = new MutationObserver(layout);
    observer.observe(grid, { childList: true, characterData: true, subtree: true });
    grid.addEventListener('load', layout, true);
    window.addEventListener('resize', layout);
    return () => {
      observer.disconnect();
      grid.removeEventListener('load', layout, true);
      window.removeEventListener('resize', layout);
    };
  }, [cards, railIndex, columnCount, isMobile]);

  return (
    <div className={`home-masonry${isMobile ? ' home-masonry--mobile' : ''}`}>
      <div ref={gridRef} className="home-masonry__grid">
        {cards.map((item, index) => (
          <div className="home-masonry__tile" key={`${item.item_type}-${item.id ?? item.query_id ?? index}`}>
            {renderTileControls ? (
              <>
                <div inert><GalleryItem>{renderContent(item)}</GalleryItem></div>
                {renderTileControls(item)}
              </>
            ) : <GalleryItem>{renderContent(item)}</GalleryItem>}
          </div>
        ))}
      </div>
    </div>
  );
}
