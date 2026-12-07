import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Search, X } from 'lucide-react';
import { listShareableArticles } from '../services/articlesApi';
import LinkShareActions from './LinkShareActions';

export default function Articles() {
  const [articles, setArticles] = useState([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    listShareableArticles(controller.signal)
      .then(items => { if (!controller.signal.aborted) setArticles(items); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry]);

  const search = query.trim().toLowerCase();
  const results = articles.filter(article =>
    [article.title, article.kicker, article.dek].some(value => String(value || '').toLowerCase().includes(search))
  );

  return <main className="sas-content">
    {selected
      ? <button type="button" className="sas-share-back" onClick={() => setSelected(null)}><ArrowLeft size={20}/>Articles</button>
      : <Link className="sas-back" to="/"><ArrowLeft size={20}/>Back</Link>}
    <h1>{selected ? selected.title : 'Articles'}</h1>
    {selected ? <>
      {selected.dek && <p className="sas-share-summary">{selected.dek}</p>}
      <LinkShareActions kind="article" title={selected.title} url={selected.url}/>
    </> : <>
      <div className="sas-search">
        <Search size={20} aria-hidden="true"/>
        <input type="search" value={query} placeholder="Find an article" aria-label="Find an article" onChange={event => setQuery(event.target.value)}/>
        {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')}><X size={20}/></button>}
      </div>
      {loading && <p className="sas-photo-status" role="status">Loading articles…</p>}
      {error && <div className="sas-photo-error" role="alert">{error}<button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button></div>}
      {!loading && !error && !results.length && <p className="sas-photo-status">{search ? 'No matching articles.' : 'No published articles.'}</p>}
      <div className="sas-quick-list sas-playlist-list">
        {results.map(article => <button key={article.id} type="button" className="sas-quick-item" onClick={() => setSelected(article)}>
          <span><strong>{article.title}</strong>{article.kicker && <small>{article.kicker}</small>}</span>
          <ChevronRight size={20} aria-hidden="true"/>
        </button>)}
      </div>
    </>}
  </main>;
}
