import { useEffect, useMemo, useRef, useState } from 'react';

const SLOTS = [['d1', 'Daily'], ['h4', '4h'], ['h1', '1h'], ['m15', '15min'], ['fin', 'Resultado final']];
const TAGS = ['Lateral', 'Canal', 'Techo-Piso', 'Piso-Techo', 'Triángulo asc.', 'Triángulo desc.', 'Triángulo sim.'];
const empty = () => ({ symbol: '', side: 'long', leverage: '', qty: '', tps: [], tags: [], closed: false, imgs: {}, apertura: '', cierre: '' });
const api = (url, opts) =>
  fetch('/api' + url, { headers: { 'Content-Type': 'application/json' }, ...opts }).then(r => (r.status === 204 ? null : r.json()));

// Reduce la captura antes de guardarla para que no pese de más
const shrink = f => new Promise(res => {
  const r = new FileReader();
  r.onerror = () => res('');
  r.onload = () => {
    const im = new Image();
    im.onerror = () => res('');
    im.onload = () => {
      const s = Math.min(1, 1400 / im.width), c = document.createElement('canvas');
      c.width = im.width * s; c.height = im.height * s;
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.72));
    };
    im.src = r.result;
  };
  r.readAsDataURL(f);
});

const fmt = (n, d = 2) => Number(n).toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
const sgn = n => (n > 0 ? '+' : '') + fmt(n);
const tone = n => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
// Tamaño de posición = apalancamiento × cantidad (se calcula solo)
const size = (l, q) => (l === '' || q === '' || l == null || q == null ? '—' : fmt(+l * +q));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Take profits parciales cargados (solo los que tienen monto)
const tpsOf = t => (t.tps || []).filter(v => v !== '' && v != null).map(Number);
// P&L = suma de los TPs parciales. Un trade abierto sin TPs todavía no tiene P&L.
const pnl = t => {
  const tps = tpsOf(t);
  return tps.length || t.closed ? tps.reduce((s, v) => s + v, 0) : null;
};

const SORTS = [['date', 'Fecha'], ['symbol', 'Activo'], ['tags', 'Etiquetas'], ['pnl', 'P&L'], ['side', 'Long/Short'], ['size', 'Tamaño de posición']];
const GET = { date: t => t.created_at, symbol: t => t.symbol, side: t => t.side, pnl, size: t => +t.leverage * +t.qty };
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// Filtro por etiquetas: 'any' = el trade tiene alguna de las elegidas, 'all' = tiene todas
const hasTags = (t, f) => !f.tags.length || (f.mode === 'all' ? f.tags.every(g => (t.tags || []).includes(g)) : f.tags.some(g => (t.tags || []).includes(g)));
// Día de la semana, fecha y hora de Buenos Aires en formato argentino, ej: "lun 08-12-2026 21:05" (el servidor guarda la hora en UTC)
const TZ = 'America/Argentina/Buenos_Aires';
const stamp = iso => {
  const date = new Date(iso);
  const [d, t] = date.toLocaleString('sv-SE', { timeZone: TZ }).split(' ');
  const [y, m, dd] = d.split('-');
  const dow = date.toLocaleDateString('es-AR', { weekday: 'short', timeZone: TZ }).replace('.', '');
  return `${dow} ${dd}-${m}-${y} ${t.slice(0, 5)}`;
};

const svg = { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const EditIcon = () => <svg {...svg}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>;
const TrashIcon = () => <svg {...svg}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>;

function Trade({ t, imgs, open, onToggle, onEdit, onDelete, onClose, onZoom }) {
  const p = pnl(t);
  const shots = SLOTS.filter(([k]) => imgs?.[k]).map(([k, l]) => ({ src: imgs[k], label: l }));
  return (
    <details open={open} className={t.closed ? '' : 'live'}>
      <summary onClick={e => { e.preventDefault(); onToggle(t.id); }}>
        <span className="d">{stamp(t.created_at)}</span>
        <b>{t.symbol}</b>
        <span className={'side ' + (t.side === 'long' ? 'pos' : 'neg')}>{t.side === 'long' ? 'Long' : 'Short'} {t.leverage}x</span>
        <span className={'res ' + tone(p)}>{p == null ? '—' : sgn(p)}</span>
        <span className="st">{t.closed ? 'Cerrado' : 'Abierto'}</span>
      </summary>
      <div className="body">
        {open && imgs === undefined && <p className="loading">Cargando capturas…</p>}
        {shots.length > 0 && (
          <div className="shots">
            {shots.map((s, i) => (
              <figure key={s.label}><img src={s.src} alt={s.label} onClick={() => onZoom({ shots, i })} /><figcaption>{s.label}</figcaption></figure>
            ))}
          </div>
        )}
        <div className="facts">
          <div><h3>Cantidad</h3><p>{t.qty}</p></div>
          <div><h3>Tamaño de posición</h3><p>{size(t.leverage, t.qty)}</p></div>
        </div>
        {(t.tags || []).length > 0 && <>
          <h3>Etiquetas</h3>
          <div className="pills">{t.tags.map(g => <span key={g} className="pill">{g}</span>)}</div>
        </>}
        {tpsOf(t).length > 0 && <>
          <h3>TPs parciales</h3>
          <ul className="tplist">
            {tpsOf(t).map((v, i) => <li key={i}><span>TP {i + 1}</span><b className={tone(v)}>{sgn(v)}</b></li>)}
          </ul>
        </>}
        {t.apertura && <><h3>Apertura</h3><p>{t.apertura}</p></>}
        {t.cierre && <><h3>Cierre</h3><p>{t.cierre}</p></>}
        <div className="row act">
          {!t.closed && <button onClick={() => onClose(t.id)}>Cerrar trade</button>}
          <button className="primary" onClick={() => onEdit(t)}>Editar</button>
          <button className="danger" onClick={() => onDelete(t.id)}>Borrar</button>
        </div>
      </div>
    </details>
  );
}

export default function App() {
  const [list, setList] = useState([]);
  const [form, setForm] = useState(empty());
  const [editId, setEditId] = useState(null);
  const [show, setShow] = useState(false);
  const [zoom, setZoom] = useState(null); // { shots, i }: capturas del trade y la que se ve ampliada
  const [error, setError] = useState('');
  const [filters, setFilters] = useState(false);
  const [sort, setSort] = useState({ key: 'date', dir: 'desc' });
  const [openId, setOpenId] = useState(null); // un solo trade abierto por vez
  const [images, setImages] = useState({}); // capturas ya descargadas, por id de trade
  const [assetFilter, setAssetFilter] = useState('');  // filtro por activo aplicado
  const [assetDialog, setAssetDialog] = useState(false);
  const [assetDraft, setAssetDraft] = useState('');
  const openAsset = () => { setAssetDraft(assetFilter); setAssetDialog(true); };
  const [tagFilter, setTagFilter] = useState({ tags: [], mode: 'any' }); // filtro por etiquetas aplicado
  const [tagDialog, setTagDialog] = useState(false);
  const [tagDraft, setTagDraft] = useState({ tags: [], mode: 'any' });
  const openTags = () => { setTagDraft(tagFilter); setTagDialog(true); };
  // Bases de datos (plantillas): cada una es una pestaña con sus propios trades
  const [journals, setJournals] = useState([]);
  const [jid, setJid] = useState(() => { try { return Number(localStorage.getItem('journal')) || null; } catch { return null; } });
  const [jDialog, setJDialog] = useState(null); // { mode: 'new' | 'rename', name, error }
  const [loading, setLoading] = useState(true);
  const jidRef = useRef(jid);
  jidRef.current = jid;

  const load = () => {
    const id = jid;
    return api(`/trades?journal=${id}`)
      .then(l => { if (id === jidRef.current) { setList(l); setLoading(false); } }) // ignora respuestas de una pestaña que ya no está activa
      .catch(() => { setError('No se pudo conectar con la API.'); setLoading(false); });
  };
  const loadJournals = () => api('/journals')
    .then(js => { setJournals(js); setJid(cur => (js.some(j => j.id === cur) ? cur : js[0]?.id ?? null)); })
    .catch(() => setError('No se pudo conectar con la API.'));
  useEffect(() => { loadJournals(); }, []);
  // Al cambiar de pestaña se limpian los filtros y se cargan los trades de esa base
  useEffect(() => {
    if (jid == null) return;
    setLoading(true); setOpenId(null); setFilters(false); setAssetFilter(''); setTagFilter({ tags: [], mode: 'any' });
    try { localStorage.setItem('journal', String(jid)); } catch {}
    load();
  }, [jid]);

  // Capturas ampliadas: ← → para pasar de una a otra (vuelve al principio al llegar al final), Esc para cerrar
  const step = d => setZoom(z => ({ ...z, i: (z.i + d + z.shots.length) % z.shots.length }));
  useEffect(() => {
    if (!zoom) return;
    const onKey = e => {
      if (e.key === 'Escape') setZoom(null);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom]);

  // El P&L total suma también los parciales de trades aún abiertos; el acierto cuenta solo los cerrados
  const withPnl = list.filter(t => pnl(t) != null);
  const total = withPnl.reduce((s, t) => s + pnl(t), 0);
  const closed = list.filter(t => t.closed);
  const wins = closed.filter(t => pnl(t) > 0).length;

  // Los trades sin P&L (abiertos y sin TPs) quedan siempre al final al ordenar por P&L
  const sorted = useMemo(() => {
    const g = GET[sort.key], m = sort.dir === 'asc' ? 1 : -1;
    return list.filter(t => (!assetFilter || t.symbol.includes(assetFilter)) && hasTags(t, tagFilter)).sort((a, b) => {
      const x = g(a), y = g(b);
      if ((x == null || y == null) && x !== y) return x == null ? 1 : -1;
      return m * cmp(x, y) || (sort.key === 'date' ? m * (a.id - b.id) : cmp(b.created_at, a.created_at) || b.id - a.id);
    });
  }, [list, sort, assetFilter, tagFilter]);
  const pick = k => setSort(s => s.key === k
    ? { key: k, dir: s.dir === 'asc' ? 'desc' : 'asc' }
    : { key: k, dir: ['symbol', 'side'].includes(k) ? 'asc' : 'desc' });

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setImg = async (k, file) => {
    if (!file) return;
    const d = await shrink(file);
    if (d) setForm(f => ({ ...f, imgs: { ...f.imgs, [k]: d } }));
  };
  const close = () => { setShow(false); setEditId(null); setForm(empty()); setError(''); };
  const save = async e => {
    e.preventDefault();
    const orig = list.find(t => t.id === editId);
    const tps = tpsOf(form);
    // Si se cambian los TPs de un trade cerrado, vuelve a quedar abierto
    const reopen = orig?.closed && !same(tps, tpsOf(orig));
    const body = JSON.stringify({ ...form, symbol: form.symbol.trim().toUpperCase(), tps, closed: reopen ? false : form.closed, journal_id: jid });
    const res = await api(editId ? `/trades/${editId}` : '/trades', { method: editId ? 'PUT' : 'POST', body });
    if (res?.error) return setError(res.error);
    setImages(m => ({ ...m, [res.id]: form.imgs }));
    close(); load();
  };
  // Las capturas pesan: la lista llega sin imágenes y se piden recién al abrir o editar un trade
  const fetchImgs = id => api(`/trades/${id}/images`).then(r => { setImages(m => ({ ...m, [id]: r })); return r; });
  const toggle = id => {
    if (openId !== id && !images[id]) fetchImgs(id).catch(() => setError('No se pudieron cargar las capturas.'));
    setOpenId(o => (o === id ? null : id));
  };
  const edit = async t => {
    let imgs = images[t.id];
    // Sin las capturas cargadas no se edita: al guardar se pisarían las existentes
    try { if (!imgs) imgs = await fetchImgs(t.id); } catch { return setError('No se pudieron cargar las capturas, así que no se puede editar.'); }
    setEditId(t.id); setForm({ ...empty(), ...t, imgs }); setShow(true); window.scrollTo(0, 0);
  };
  const closeTrade = async id => { await api(`/trades/${id}/status`, { method: 'PATCH', body: JSON.stringify({ closed: true }) }); load(); };
  const remove = async id => { if (window.confirm('¿Borrar este trade?')) { await api(`/trades/${id}`, { method: 'DELETE' }); load(); } };

  const activeJournal = journals.find(j => j.id === jid);
  const saveJournal = async e => {
    e.preventDefault();
    const isNew = jDialog.mode === 'new';
    const res = await api(isNew ? '/journals' : `/journals/${jid}`, { method: isNew ? 'POST' : 'PATCH', body: JSON.stringify({ name: jDialog.name }) });
    if (res?.error) return setJDialog(d => ({ ...d, error: res.error }));
    setJDialog(null);
    await loadJournals();
    if (isNew) setJid(res.id);
  };
  const removeJournal = async () => {
    if (!window.confirm(`¿Borrar la base de datos «${activeJournal.name}» con sus ${list.length} trades? Esta acción no se puede deshacer.`)) return;
    const res = await api(`/journals/${jid}`, { method: 'DELETE' });
    if (res?.error) return setError(res.error);
    loadJournals();
  };

  return (
    <main>
      <header>
        <h1><img className="logo" src="/favicon.svg" alt="" />Mi bitácora</h1>
      </header>
      {error && <p className="neg">{error}</p>}
      {!show && (
        <div className="tabs" role="tablist">
          {journals.map(j => (
            <button key={j.id} role="tab" aria-selected={j.id === jid} className={j.id === jid ? 'tab on' : 'tab'} onClick={() => setJid(j.id)}>{j.name}</button>
          ))}
          <button className="tab add" aria-label="Nueva base de datos" title="Nueva base de datos" onClick={() => setJDialog({ mode: 'new', name: `Base ${journals.length + 1}` })}>+</button>
          <span className="grow" />
          <button className="primary icon" disabled={!activeJournal} aria-label="Renombrar base de datos" title="Renombrar base de datos"
            onClick={() => setJDialog({ mode: 'rename', name: activeJournal.name })}><EditIcon /></button>
          <button className="danger icon" disabled={journals.length <= 1} aria-label="Borrar base de datos"
            title={journals.length <= 1 ? 'Tiene que quedar al menos una base de datos' : 'Borrar base de datos'} onClick={removeJournal}><TrashIcon /></button>
        </div>
      )}
      <div className="summary">
        <div><span>P&amp;L total</span><b className={tone(total)}>{withPnl.length ? sgn(total) : '—'}</b></div>
        <div><span>Acierto</span><b>{closed.length ? fmt((wins / closed.length) * 100, 0) + '%' : '—'}</b></div>
        <div><span>Trades</span><b>{list.length}</b></div>
        <button className={'primary new' + (show ? '' : ' plus')} aria-label={show ? 'Cancelar' : 'Nuevo trade'} title={show ? 'Cancelar' : 'Nuevo trade'}
          onClick={() => (show ? close() : setShow(true))}>{show ? 'Cancelar' : '+'}</button>
      </div>

      {show && (
        <form className="form" onSubmit={save}>
          <p className="state">Base de datos: <b>{activeJournal?.name}</b></p>
          <div className="grid3">
            <label>Activo<input required placeholder="BTCUSDT" value={form.symbol} onChange={e => set('symbol', e.target.value)} /></label>
            <label>Apalancamiento<input required type="number" step="any" placeholder="5" value={form.leverage} onChange={e => set('leverage', e.target.value)} /></label>
            <label>Cantidad<input required type="number" step="any" value={form.qty} onChange={e => set('qty', e.target.value)} /></label>
          </div>
          <div className="seg">
            {['long', 'short'].map(s => (
              <button type="button" key={s} className={form.side === s ? `on ${s}` : ''} onClick={() => set('side', s)}>{s === 'long' ? 'Long' : 'Short'}</button>
            ))}
          </div>
          <div className="tags">
            <span>Etiquetas</span>
            {TAGS.map(g => (
              <button type="button" key={g} aria-pressed={form.tags.includes(g)} className={form.tags.includes(g) ? 'on' : ''}
                onClick={() => set('tags', TAGS.filter(x => (x === g ? !form.tags.includes(g) : form.tags.includes(x))))}>{g}</button>
            ))}
          </div>
          <div className="tps">
            <span>Take profits parciales</span>
            {form.tps.map((v, i) => (
              <div className="tp" key={i}>
                <input type="number" step="any" placeholder={`TP ${i + 1} (USD)`} value={v}
                  onChange={e => set('tps', form.tps.map((x, j) => (j === i ? e.target.value : x)))} />
                <button type="button" onClick={() => set('tps', form.tps.filter((_, j) => j !== i))}>Quitar</button>
              </div>
            ))}
            <div className="row">
              <button type="button" onClick={() => set('tps', [...form.tps, ''])}>Agregar TP parcial</button>
              {pnl(form) != null && <span className="total">P&amp;L total: <b className={tone(pnl(form))}>{sgn(pnl(form))}</b></span>}
            </div>
          </div>
          <div className="shots">
            {SLOTS.map(([k, l]) => (
              <div key={k} className="shot">
                <span>{l}</span>
                <div className="slot" tabIndex="0"
                  onPaste={e => { e.preventDefault(); setImg(k, [...e.clipboardData.items].find(i => i.type.startsWith('image/'))?.getAsFile()); }}>
                  {form.imgs[k] ? <img src={form.imgs[k]} alt={l} /> : <span>Hacé clic y pegá con Ctrl+V</span>}
                </div>
              </div>
            ))}
          </div>
          <label>Explicación de apertura<textarea rows="3" value={form.apertura} onChange={e => set('apertura', e.target.value)} /></label>
          <label>Conclusión de cierre<textarea rows="3" value={form.cierre} onChange={e => set('cierre', e.target.value)} /></label>
          {editId && <p className="state">Estado: {form.closed ? 'cerrado' : 'abierto'}</p>}
          <div className="row end">
            {editId && form.closed && <button type="button" onClick={() => set('closed', false)}>Reabrir trade</button>}
            {editId && <button type="button" onClick={close}>Cancelar edición</button>}
            <button className="primary">Guardar trade</button>
          </div>
        </form>
      )}

      {/* Al editar un trade solo queda el formulario: se ocultan los filtros y la tabla */}
      {!editId && <>
      <div className="toolbar">
        <button aria-expanded={filters} onClick={() => setFilters(f => !f)}>Filtros</button>
        {!filters && assetFilter && <>
          <span>Activo: <b>{assetFilter}</b></span>
          <button onClick={() => setAssetFilter('')}>Quitar activo</button>
        </>}
        {!filters && tagFilter.tags.length > 0 && <>
          <span>Etiquetas: <b>{tagFilter.tags.join(', ')}</b> ({tagFilter.mode === 'all' ? 'todas' : 'alguna'})</span>
          <button onClick={() => setTagFilter({ tags: [], mode: 'any' })}>Quitar etiquetas</button>
        </>}
        {filters && <>
          {SORTS.map(([k, l]) => k === 'symbol' ? (
            <button key={k} className={assetFilter ? 'on' : ''} onClick={openAsset}>{l}{assetFilter && `: ${assetFilter}`}</button>
          ) : k === 'tags' ? (
            <button key={k} className={tagFilter.tags.length ? 'on' : ''} onClick={openTags}>{l}{tagFilter.tags.length > 0 && `: ${tagFilter.tags.join(', ')}`}</button>
          ) : (
            <button key={k} className={sort.key === k ? 'on' : ''} onClick={() => pick(k)}>
              {l}{sort.key === k && (sort.dir === 'asc' ? ' ↑' : ' ↓')}
            </button>
          ))}
        </>}
      </div>

      <div className="list">
        {sorted.map(t => (
          <Trade key={t.id} t={t} imgs={images[t.id]} open={openId === t.id} onToggle={toggle}
            onEdit={edit} onDelete={remove} onClose={closeTrade} onZoom={setZoom} />
        ))}
        {!list.length && !loading && <p className="empty">Todavía no hay trades. Cargá el primero con el botón +.</p>}
        {list.length > 0 && !sorted.length && <p className="empty">Ningún trade coincide con los filtros aplicados.</p>}
      </div>
      </>}

      <footer className="credit">@tomarieme</footer>
      {zoom && (
        <div className="zoom" onClick={() => setZoom(null)}>
          <img src={zoom.shots[zoom.i].src} alt={zoom.shots[zoom.i].label} />
          <p className="zcap">{zoom.shots[zoom.i].label} ({zoom.i + 1}/{zoom.shots.length}){zoom.shots.length > 1 && ' – usá ← → para pasar de una a otra'}</p>
          {zoom.shots.length > 1 && <>
            <button className="znav prev" aria-label="Captura anterior" onClick={e => { e.stopPropagation(); step(-1); }}>‹</button>
            <button className="znav next" aria-label="Captura siguiente" onClick={e => { e.stopPropagation(); step(1); }}>›</button>
          </>}
        </div>
      )}
      {assetDialog && (
        <div className="modal" onClick={() => setAssetDialog(false)}>
          <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="asset-title"
            onClick={e => e.stopPropagation()} onKeyDown={e => e.key === 'Escape' && setAssetDialog(false)}
            onSubmit={e => { e.preventDefault(); setAssetFilter(assetDraft.trim().toUpperCase()); setAssetDialog(false); }}>
            <h2 id="asset-title">Filtrar por activo</h2>
            <label>Activo<input autoFocus placeholder="BTC" value={assetDraft} onChange={e => setAssetDraft(e.target.value)} /></label>
            <p className="hint">Muestra los trades cuyo activo contiene lo que escribas (por ejemplo, BTC incluye BTCUSDT).</p>
            <div className="row end">
              {assetFilter && <button type="button" onClick={() => { setAssetFilter(''); setAssetDialog(false); }}>Quitar filtro</button>}
              <button type="button" onClick={() => setAssetDialog(false)}>Cancelar</button>
              <button className="primary">Aplicar filtro</button>
            </div>
          </form>
        </div>
      )}
      {jDialog && (
        <div className="modal" onClick={() => setJDialog(null)}>
          <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="j-title"
            onClick={e => e.stopPropagation()} onKeyDown={e => e.key === 'Escape' && setJDialog(null)} onSubmit={saveJournal}>
            <h2 id="j-title">{jDialog.mode === 'new' ? 'Nueva base de datos' : 'Renombrar base de datos'}</h2>
            <label>Nombre
              <input autoFocus maxLength="40" value={jDialog.name} onFocus={e => e.target.select()}
                onChange={e => setJDialog(d => ({ ...d, name: e.target.value, error: '' }))} />
            </label>
            {jDialog.error && <p className="neg state">{jDialog.error}</p>}
            <div className="row end">
              <button type="button" onClick={() => setJDialog(null)}>Cancelar</button>
              <button className="primary">{jDialog.mode === 'new' ? 'Crear' : 'Guardar'}</button>
            </div>
          </form>
        </div>
      )}
      {tagDialog && (
        <div className="modal" onClick={() => setTagDialog(false)}>
          <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="tag-title"
            onClick={e => e.stopPropagation()} onKeyDown={e => e.key === 'Escape' && setTagDialog(false)}
            onSubmit={e => { e.preventDefault(); setTagFilter(tagDraft); setTagDialog(false); }}>
            <h2 id="tag-title">Filtrar por etiquetas</h2>
            <div className="tags">
              {TAGS.map(g => (
                <button type="button" key={g} autoFocus={g === TAGS[0]} aria-pressed={tagDraft.tags.includes(g)}
                  className={tagDraft.tags.includes(g) ? 'on' : ''}
                  onClick={() => setTagDraft(d => ({ ...d, tags: TAGS.filter(x => (x === g ? !d.tags.includes(g) : d.tags.includes(x))) }))}>{g}</button>
              ))}
            </div>
            <div className="tags">
              <span>Coincidencia</span>
              {[['any', 'Alguna'], ['all', 'Todas']].map(([m, l]) => (
                <button type="button" key={m} aria-pressed={tagDraft.mode === m} className={tagDraft.mode === m ? 'on' : ''}
                  onClick={() => setTagDraft(d => ({ ...d, mode: m }))}>{l}</button>
              ))}
            </div>
            <p className="hint">Alguna: trades con al menos una de las etiquetas elegidas. Todas: trades que tengan todas las elegidas.</p>
            <div className="row end">
              {tagFilter.tags.length > 0 && <button type="button" onClick={() => { setTagFilter({ tags: [], mode: 'any' }); setTagDialog(false); }}>Quitar filtro</button>}
              <button type="button" onClick={() => setTagDialog(false)}>Cancelar</button>
              <button className="primary">Aplicar filtro</button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
