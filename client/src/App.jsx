import { useEffect, useMemo, useRef, useState } from 'react';

const SLOTS = [['d1', 'Daily'], ['h4', '4h'], ['h1', '1h'], ['m15', '15min'], ['fin', 'Resultado final']];
// Etiquetas agrupadas por categoría
const TAG_GROUPS = [
  ['Estructura', ['Lateral', 'Canal alcista', 'Canal bajista']],
  ['Figuras', ['Triángulo asc.', 'Triángulo desc.', 'Triángulo sim.', 'Cuña asc.', 'Cuña desc.', 'Bull flag', 'Bear flag', 'HCH']],
  ['Otros', ['Techo-Piso', 'Piso-Techo', 'Quiebre', 'Fakeout', 'Con retest', 'Sin retest', 'Vol. asc', 'Vol. desc']],
];
const TAGS = TAG_GROUPS.flatMap(([, items]) => items);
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

const ICONS = {
  plus: ['M12 5v14', 'M5 12h14'],
  x: ['M18 6 6 18', 'M6 6l12 12'],
  edit: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z'],
  trash: ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6', 'M10 11v6', 'M14 11v6'],
  pin: ['M12 17v5', 'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z'],
  filter: ['M22 3H2l8 9.46V19l4 2v-8.54L22 3z'],
  db: ['M21 5c0 1.66-4.03 3-9 3S3 6.66 3 5s4.03-3 9-3 9 1.34 9 3z', 'M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5', 'M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3'],
};
const Icon = ({ n, size = 18, fill = false }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ICONS[n].map((d, i) => <path key={i} d={d} />)}
  </svg>
);

// Selector de etiquetas (varias a la vez), separado por categorías
const TagPicker = ({ value, onToggle, autoFocusFirst = false }) => (
  <div className="tag-groups">
    {TAG_GROUPS.map(([name, items]) => (
      <div key={name} className="tag-group" role="group" aria-label={name}>
        <span className="tag-group-name">{name}</span>
        <div className="tags">
          {items.map(g => (
            <button type="button" key={g} autoFocus={autoFocusFirst && g === TAGS[0]} aria-pressed={value.includes(g)}
              className={value.includes(g) ? 'on' : ''} onClick={() => onToggle(g)}>{g}</button>
          ))}
        </div>
      </div>
    ))}
  </div>
);

// Fila de la lista: al hacer clic se abre el detalle del trade en un diálogo
function TradeRow({ t, onOpen }) {
  const p = pnl(t);
  const tags = TAGS.filter(g => t.tags?.includes(g)); // siempre en orden de categoría: estructura, figuras, otros
  return (
    <button type="button" className={'item' + (t.closed ? '' : ' live') + (t.pinned ? ' pinned' : '')} aria-haspopup="dialog" onClick={e => onOpen(t.id, e.currentTarget)}>
      <span className="d">
        <span>{stamp(t.created_at)}</span>
        {tags.length > 0 && <span className="mini">{tags.map(g => <i key={g}>{g}</i>)}</span>}
      </span>
      <b className="sym">{t.symbol}{t.pinned && <Icon n="pin" size={13} fill />}</b>
      <span className={'side ' + (t.side === 'long' ? 'pos' : 'neg')}>{t.side === 'long' ? 'Long' : 'Short'} {t.leverage}x</span>
      <span className={'res ' + tone(p)}>{p == null ? '—' : sgn(p)}</span>
      <span className="st">{t.closed ? 'Cerrado' : 'Abierto'}</span>
    </button>
  );
}

function TradeDialog({ t, imgs, onClose, onEdit, onDelete, onCloseTrade, onPin, onZoom }) {
  const p = pnl(t), tps = tpsOf(t);
  const tags = TAGS.filter(g => t.tags?.includes(g));
  const shots = SLOTS.filter(([k]) => imgs?.[k]).map(([k, l]) => ({ src: imgs[k], label: l }));
  return (
    <div className="modal" onClick={onClose}>
      <div className="detail" role="dialog" aria-modal="true" aria-labelledby="detail-title" onClick={e => e.stopPropagation()}>
        <header className="detail-head">
          <div>
            <h2 id="detail-title">{t.symbol}<span className={t.side === 'long' ? 'pos' : 'neg'}>{t.side === 'long' ? 'Long' : 'Short'} {t.leverage}x</span>{t.pinned && <Icon n="pin" size={16} fill />}</h2>
            <p className="meta">
              <span>{stamp(t.created_at)}</span>
              <span>Estado: <b>{t.closed ? 'cerrado' : 'abierto'}</b></span>
              {p != null && <span>P&amp;L <b className={tone(p)}>{sgn(p)}</b></span>}
            </p>
          </div>
          <button className="ibtn" autoFocus aria-label="Cerrar" title="Cerrar" onClick={onClose}><Icon n="x" /></button>
        </header>
        <div className="body">
          <div className="metrics">
            <div className="metric"><span>Apalancamiento</span><b>{t.leverage}x</b></div>
            <div className="metric"><span>Cantidad</span><b>{t.qty}</b></div>
            <div className="metric"><span>Tamaño de posición</span><b>{size(t.leverage, t.qty)}</b></div>
          </div>
          {imgs === undefined && <p className="loading">Cargando capturas…</p>}
          {shots.length > 0 && (
            <section>
              <h4>Capturas</h4>
              <div className="gallery">
                {shots.map((s, i) => (
                  <figure key={s.label}>
                    <img src={s.src} alt={s.label} onClick={() => onZoom({ shots, i })} />
                    <figcaption>{s.label}</figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}
          {t.apertura && <section><h4>Explicación de apertura</h4><p className="note">{t.apertura}</p></section>}
          {t.cierre && <section><h4>Conclusión de cierre</h4><p className="note">{t.cierre}</p></section>}
          {tps.length > 0 && (
            <section>
              <h4>Cierres parciales</h4>
              <ul className="tplist">
                {tps.map((v, i) => <li key={i}><span>TP {i + 1}</span><b className={tone(v)}>{sgn(v)}</b></li>)}
                <li className="total"><span>Total</span><b className={tone(p)}>{sgn(p)}</b></li>
              </ul>
            </section>
          )}
          {tags.length > 0 && (
            <section><h4>Etiquetas</h4><div className="pills">{tags.map(g => <span key={g} className="pill">{g}</span>)}</div></section>
          )}
        </div>
        <div className="actions">
          {!t.closed && <button onClick={() => onCloseTrade(t.id)}>Cerrar trade</button>}
          <button className={'ibtn pin' + (t.pinned ? ' on' : '')} aria-pressed={!!t.pinned} aria-label={t.pinned ? 'Quitar pin' : 'Destacar con pin'}
            title={t.pinned ? 'Quitar pin' : 'Destacar con pin'} onClick={() => onPin(t)}><Icon n="pin" fill={!!t.pinned} /></button>
          <button className="ibtn primary" aria-label="Editar trade" title="Editar" onClick={() => onEdit(t)}><Icon n="edit" /></button>
          <button className="ibtn danger" aria-label="Borrar trade" title="Borrar" onClick={() => onDelete(t.id)}><Icon n="trash" /></button>
        </div>
      </div>
    </div>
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
  const [assetFilter, setAssetFilter] = useState('');
  const [assetDialog, setAssetDialog] = useState(false);
  const [assetDraft, setAssetDraft] = useState('');
  const [tagFilter, setTagFilter] = useState({ tags: [], mode: 'any' });
  const [tagDialog, setTagDialog] = useState(false);
  const [tagDraft, setTagDraft] = useState({ tags: [], mode: 'any' });
  // Bases de datos (plantillas): cada una es una pestaña con sus propios trades
  const [journals, setJournals] = useState([]);
  const [jid, setJid] = useState(() => { try { return Number(localStorage.getItem('journal')) || null; } catch { return null; } });
  const [jDialog, setJDialog] = useState(null); // { mode: 'new' | 'rename', name, error }
  const [loading, setLoading] = useState(true);
  const jidRef = useRef(jid);
  jidRef.current = jid;
  const triggerRef = useRef(null); // fila que abrió el detalle, para devolverle el foco al cerrarlo
  const initialRef = useRef(''); // estado inicial del formulario, para avisar si hay cambios sin guardar

  const openAsset = () => { setAssetDraft(assetFilter); setAssetDialog(true); };
  const openTags = () => { setTagDraft(tagFilter); setTagDialog(true); };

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
  // Al cambiar de base de datos se limpian los filtros y se cargan sus trades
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

  const menuRef = useRef(null);
  useEffect(() => {
    if (!filters) return;
    const onDown = e => { if (!menuRef.current?.contains(e.target)) setFilters(false); };
    const onKey = e => { if (e.key === 'Escape') setFilters(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [filters]);

  // Detalle y formulario van en diálogos: Esc los cierra (el formulario pide confirmar si hay cambios sin guardar),
  // se bloquea el scroll del fondo y, al cerrar todo, el foco vuelve al botón o a la fila que los abrió
  const modalOpen = openId != null || show;
  const cancelRef = useRef(null);
  useEffect(() => {
    if (!modalOpen) return;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; triggerRef.current?.focus?.(); };
  }, [modalOpen]);
  useEffect(() => {
    if (!modalOpen || zoom) return;
    const onKey = e => { if (e.key === 'Escape') (show ? cancelRef.current() : setOpenId(null)); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, zoom, show]);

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
  const cancel = () => {
    if (JSON.stringify(form) !== initialRef.current && !window.confirm('Hay cambios sin guardar. ¿Descartarlos?')) return;
    close();
  };
  cancelRef.current = cancel;
  const openNew = el => {
    triggerRef.current = el;
    const f = empty();
    initialRef.current = JSON.stringify(f);
    setForm(f); setEditId(null); setShow(true);
  };
  const save = async e => {
    e.preventDefault();
    const orig = list.find(t => t.id === editId);
    const tps = tpsOf(form);
    // Si se cambian los TPs de un trade cerrado, vuelve a quedar abierto
    const reopen = orig?.closed && !same(tps, tpsOf(orig));
    const body = JSON.stringify({ ...form, symbol: form.symbol.trim().toUpperCase(), tps, tags: TAGS.filter(g => form.tags.includes(g)), closed: reopen ? false : form.closed, journal_id: jid });
    const res = await api(editId ? `/trades/${editId}` : '/trades', { method: editId ? 'PUT' : 'POST', body });
    if (res?.error) return setError(res.error);
    setImages(m => ({ ...m, [res.id]: form.imgs }));
    close(); load();
  };
  // Las capturas pesan: la lista llega sin imágenes y se piden recién al abrir o editar un trade
  const fetchImgs = id => api(`/trades/${id}/images`).then(r => { setImages(m => ({ ...m, [id]: r })); return r; });
  const openTrade = (id, el) => {
    triggerRef.current = el;
    if (!images[id]) fetchImgs(id).catch(() => setError('No se pudieron cargar las capturas.'));
    setOpenId(id);
  };
  const edit = async t => {
    let imgs = images[t.id];
    // Sin las capturas cargadas no se edita: al guardar se pisarían las existentes
    try { if (!imgs) imgs = await fetchImgs(t.id); } catch { return setError('No se pudieron cargar las capturas, así que no se puede editar.'); }
    const f = { ...empty(), ...t, imgs };
    initialRef.current = JSON.stringify(f);
    setOpenId(null); setEditId(t.id); setForm(f); setShow(true);
  };
  const closeTrade = async id => { await api(`/trades/${id}/status`, { method: 'PATCH', body: JSON.stringify({ closed: true }) }); load(); };
  const pinTrade = async t => { await api(`/trades/${t.id}/pin`, { method: 'PATCH', body: JSON.stringify({ pinned: !t.pinned }) }); load(); };
  const remove = async id => { if (window.confirm('¿Borrar este trade?')) { await api(`/trades/${id}`, { method: 'DELETE' }); setOpenId(null); load(); } };

  const activeJournal = journals.find(j => j.id === jid);
  const current = list.find(t => t.id === openId);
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
    <div className="app">
      <aside className="sidebar">
        <div className="brand"><img className="logo" src="/favicon.svg" alt="" /><h1>Mi bitácora</h1></div>

        <nav aria-label="Bases de datos">
          <div className="side-head">
            <span>Bases de datos</span>
            <span className="icons">
              <button className="ibtn" aria-label="Nueva base de datos" title="Nueva base de datos"
                onClick={() => setJDialog({ mode: 'new', name: `Base ${journals.length + 1}` })}><Icon n="plus" /></button>
              <button className="ibtn primary" disabled={!activeJournal} aria-label="Renombrar base de datos" title="Renombrar base de datos"
                onClick={() => setJDialog({ mode: 'rename', name: activeJournal.name })}><Icon n="edit" /></button>
              <button className="ibtn danger" disabled={journals.length <= 1} aria-label="Borrar base de datos"
                title={journals.length <= 1 ? 'Tiene que quedar al menos una base de datos' : 'Borrar base de datos'} onClick={removeJournal}><Icon n="trash" /></button>
            </span>
          </div>
          <ul className="navlist" role="tablist">
            {journals.map(j => (
              <li key={j.id}>
                <button role="tab" aria-selected={j.id === jid} className={'nav' + (j.id === jid ? ' on' : '')} onClick={() => setJid(j.id)}>
                  <Icon n="db" /><span>{j.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <button className="primary btn-new" aria-label="Nuevo trade" title="Nuevo trade"
          onClick={e => openNew(e.currentTarget)}><Icon n="plus" size={24} /></button>
      </aside>

      <main>
        {error && !show && <p className="alert" role="alert">{error}</p>}
        <div className="summary">
          <div><span>P&amp;L total</span><b className={tone(total)}>{withPnl.length ? sgn(total) : '—'}</b></div>
          <div><span>Acierto</span><b>{closed.length ? fmt((wins / closed.length) * 100, 0) + '%' : '—'}</b></div>
          <div><span>Trades</span><b>{list.length}</b></div>
          <div className="filter-wrap" ref={menuRef}>
            <button className={'ibtn' + (assetFilter || tagFilter.tags.length ? ' on' : '')} aria-label="Filtros y orden" title="Filtros y orden"
              aria-expanded={filters} aria-haspopup="true" onClick={() => setFilters(f => !f)}><Icon n="filter" /></button>
            {filters && (
              <div className="popover" aria-label="Filtros y orden">
                {SORTS.map(([k, l]) => {
                  const isAsset = k === 'symbol', isTags = k === 'tags';
                  const active = isAsset ? !!assetFilter : isTags ? tagFilter.tags.length > 0 : sort.key === k;
                  return (
                    <button key={k} className={'nav' + (active ? ' on' : '')}
                      onClick={() => { setFilters(false); if (isAsset) openAsset(); else if (isTags) openTags(); else pick(k); }}>
                      <span>{l}{!isAsset && !isTags && sort.key === k && (sort.dir === 'asc' ? ' ↑' : ' ↓')}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        {(assetFilter || tagFilter.tags.length > 0) && (
          <div className="chips">
            {assetFilter && <button className="chip" title="Quitar filtro de activo" onClick={() => setAssetFilter('')}>Activo: {assetFilter} <Icon n="x" size={12} /></button>}
            {tagFilter.tags.length > 0 && (
              <button className="chip" title="Quitar filtro de etiquetas" onClick={() => setTagFilter({ tags: [], mode: 'any' })}>
                Etiquetas: {tagFilter.tags.join(', ')} ({tagFilter.mode === 'all' ? 'todas' : 'alguna'}) <Icon n="x" size={12} />
              </button>
            )}
          </div>
        )}
        {show && (
          <div className="modal" onClick={cancel}>
          <form className="detail form" role="dialog" aria-modal="true" aria-labelledby="form-title" onClick={e => e.stopPropagation()} onSubmit={save}>
            <header className="detail-head">
              <div>
                <h2 id="form-title">{editId ? `Editar ${form.symbol || 'trade'}` : 'Nuevo trade'}</h2>
                <p className="meta">
                  <span>Base de datos: <b>{activeJournal?.name}</b></span>
                  {editId && <span>Estado: <b>{form.closed ? 'cerrado' : 'abierto'}</b></span>}
                </p>
              </div>
              <button type="button" className="ibtn" aria-label="Cerrar" title="Cerrar" onClick={cancel}><Icon n="x" /></button>
            </header>
            <div className="form-body">

            <fieldset>
              <legend>Operación</legend>
              <div className="seg" role="group" aria-label="Dirección">
                {['long', 'short'].map(s => (
                  <button type="button" key={s} aria-pressed={form.side === s} className={form.side === s ? `on ${s}` : ''} onClick={() => set('side', s)}>
                    {s === 'long' ? 'Long' : 'Short'}
                  </button>
                ))}
              </div>
              <div className="grid3">
                <label>Activo *<input required autoFocus placeholder="BTCUSDT" value={form.symbol} onChange={e => set('symbol', e.target.value)} /></label>
                <label>Apalancamiento *<input required type="number" step="any" min="0" placeholder="5" value={form.leverage} onChange={e => set('leverage', e.target.value)} /></label>
                <label>Cantidad *<input required type="number" step="any" min="0" value={form.qty} onChange={e => set('qty', e.target.value)} /></label>
              </div>
            </fieldset>

            <fieldset>
              <legend>Etiquetas</legend>
              <TagPicker value={form.tags} onToggle={g => set('tags', TAGS.filter(x => (x === g ? !form.tags.includes(g) : form.tags.includes(x))))} />
            </fieldset>

            <fieldset>
              <legend>Cierres parciales</legend>
              {form.tps.map((v, i) => (
                <div className="tp" key={i}>
                  <span>TP {i + 1}</span>
                  <input type="number" step="any" placeholder="Monto en USD" aria-label={`TP ${i + 1} en USD`} value={v}
                    onChange={e => set('tps', form.tps.map((x, j) => (j === i ? e.target.value : x)))} />
                  <button type="button" className="ibtn" aria-label={`Quitar TP ${i + 1}`} title="Quitar"
                    onClick={() => set('tps', form.tps.filter((_, j) => j !== i))}><Icon n="trash" size={16} /></button>
                </div>
              ))}
              <div className="tp-foot">
                <button type="button" className="add" onClick={() => set('tps', [...form.tps, ''])}><Icon n="plus" size={16} /> Agregar TP parcial</button>
                {pnl(form) != null && <span className="total">P&amp;L total <b className={tone(pnl(form))}>{sgn(pnl(form))}</b></span>}
              </div>
            </fieldset>

            <fieldset>
              <legend>Capturas</legend>
              <p className="hint">Hacé clic en una casilla y pegá la captura con Ctrl+V.</p>
              <div className="slots">
                {SLOTS.map(([k, l]) => (
                  <div key={k} className="shot">
                    <span>{l}</span>
                    <div className="slot" tabIndex="0"
                      onPaste={e => { e.preventDefault(); setImg(k, [...e.clipboardData.items].find(i => i.type.startsWith('image/'))?.getAsFile()); }}>
                      {form.imgs[k] ? <>
                        <img src={form.imgs[k]} alt={l} />
                        <button type="button" className="rm" aria-label={`Quitar captura ${l}`} title="Quitar captura"
                          onClick={e => { e.stopPropagation(); set('imgs', Object.fromEntries(Object.entries(form.imgs).filter(([x]) => x !== k))); }}><Icon n="x" size={14} /></button>
                      </> : <span>Pegá la captura</span>}
                    </div>
                  </div>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend>Notas</legend>
              <label>Explicación de apertura<textarea rows="3" value={form.apertura} onChange={e => set('apertura', e.target.value)} /></label>
              <label>Conclusión de cierre<textarea rows="3" value={form.cierre} onChange={e => set('cierre', e.target.value)} /></label>
            </fieldset>

            {error && <p className="alert" role="alert">{error}</p>}
            </div>
            <div className="form-actions">
              {editId && form.closed && <button type="button" onClick={() => set('closed', false)}>Reabrir trade</button>}
              <button type="button" onClick={cancel}>{editId ? 'Cancelar edición' : 'Cancelar'}</button>
              <button className="primary">Guardar trade</button>
            </div>
          </form>
          </div>
        )}

        <div className="list">
          {sorted.map(t => <TradeRow key={t.id} t={t} onOpen={openTrade} />)}
          {!list.length && !loading && <p className="empty">Todavía no hay trades. Tocá + para cargar el primero.</p>}
          {list.length > 0 && !sorted.length && <p className="empty">Ningún trade coincide con los filtros aplicados.</p>}
        </div>

        <footer className="credit">@tomarieme</footer>
      </main>

      {current && (
        <TradeDialog t={current} imgs={images[current.id]} onClose={() => setOpenId(null)} onEdit={edit} onDelete={remove}
          onCloseTrade={closeTrade} onPin={pinTrade} onZoom={setZoom} />
      )}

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
            {jDialog.error && <p className="neg hint">{jDialog.error}</p>}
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
            <TagPicker value={tagDraft.tags} autoFocusFirst
              onToggle={g => setTagDraft(d => ({ ...d, tags: TAGS.filter(x => (x === g ? !d.tags.includes(g) : d.tags.includes(x))) }))} />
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
    </div>
  );
}
