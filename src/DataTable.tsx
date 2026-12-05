// A list table in the style of the AWS console: sortable headers, numbered
// pages, and a ⚙ settings panel (page size, which columns show, their order).
// Callers supply the current page and sort order. Settings are kept per browser.
import {useEffect, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import {ArrowUp, ArrowDown, ArrowUpDown, ChevronLeft, ChevronRight, Settings, GripVertical} from 'lucide-react';

export type Column<T> = {
  id: string;
  label: string;
  sortKey?: string; // API sort key; no key = not sortable
  render: (row: T) => ReactNode;
  className?: string;
  required?: boolean; // cannot be hidden (the column that opens the row)
  widthWeight?: number; // relative share of the table before columns are resized
  hidden?: boolean; // hidden until turned on in settings
};

export type TextSize = 'small' | 'medium' | 'large';
export type TablePrefs = {order: string[]; hidden: string[]; pageSize: number; textSize: TextSize; widths: Record<string, number>};
const MIN_COLUMN_WIDTH = 64;
const MAX_COLUMN_WIDTH = 1600;
const columnWidth = (width: number) => Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(width)));

export const TEXT_SIZES: [TextSize, string][] = [['small', '小'], ['medium', '標準'], ['large', '大']];
// The text size is one choice for every table, not per table.
const TEXT_SIZE_KEY = 'cbs-table-text-size';
const DEFAULT_TEXT_SIZE: TextSize = 'small';
function savedTextSize(): TextSize {
  try {
    const v = localStorage.getItem(TEXT_SIZE_KEY);
    if (v === 'small' || v === 'medium' || v === 'large') return v;
  } catch { /* default */ }
  return DEFAULT_TEXT_SIZE;
}

export const PAGE_SIZES = [10, 20, 50, 100];

function defaults<T>(columns: Column<T>[]): TablePrefs {
  return {order: columns.map(c => c.id), hidden: columns.filter(c => c.hidden).map(c => c.id), pageSize: 50, textSize: DEFAULT_TEXT_SIZE, widths: {}};
}

// Saved settings survive new columns being added or old ones removed.
function fit<T>(p: TablePrefs, columns: Column<T>[]): TablePrefs {
  const ids = columns.map(c => c.id);
  const order = [...p.order.filter(id => ids.includes(id)), ...ids.filter(id => !p.order.includes(id))];
  const hidden = p.hidden.filter(id => ids.includes(id) && !columns.find(c => c.id === id)?.required);
  const widths = Object.fromEntries(Object.entries(p.widths ?? {}).filter(([id, width]) => ids.includes(id) && Number.isFinite(width))
    .map(([id, width]) => [id, columnWidth(width)]));
  return {order, hidden, widths, pageSize: PAGE_SIZES.includes(p.pageSize) ? p.pageSize : 50, textSize: savedTextSize()};
}

export function useTablePrefs<T>(storageKey: string, columns: Column<T>[], previousOrder?: string[]) {
  const [prefs, setPrefs] = useState<TablePrefs>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as TablePrefs;
        if (previousOrder && saved.order.join(',') === previousOrder.join(',')) {
          saved.order = columns.map(c => c.id);
        }
        return fit(saved, columns);
      }
    } catch { /* fall back to the defaults */ }
    return {...defaults(columns), textSize: savedTextSize()};
  });
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(prefs));
      localStorage.setItem(TEXT_SIZE_KEY, prefs.textSize);
    } catch { /* settings just won't persist */ }
  }, [storageKey, prefs]);
  return [prefs, setPrefs] as const;
}

// Clicking a header: ascending, descending, then back to the default order.
function nextSort(cur: string, key: string) {
  return cur === key ? '-' + key : cur === '-' + key ? '' : key;
}

function SortHeader<T>({col, sort, onSort, children}: {
  col: Column<T>; sort: string; onSort: (s: string) => void; children: ReactNode;
}) {
  const key = col.sortKey;
  const dir = key && sort === key ? 'ascending' : key && sort === '-' + key ? 'descending' : undefined;
  const Icon = dir === 'ascending' ? ArrowUp : dir === 'descending' ? ArrowDown : ArrowUpDown;
  return <th aria-sort={dir} className={col.className} data-width-column={col.id}>
    {key ? <button type="button" className={'sort-button' + (dir ? ' sorted' : '')}
      onClick={() => onSort(nextSort(sort, key))}>{col.label}<Icon size={12} aria-hidden/></button> : col.label}
    {children}
  </th>;
}

// 1 2 3 … 17 with the current page and its neighbours.
function pageList(page: number, pages: number): (number | '…')[] {
  if (pages <= 7) return Array.from({length: pages}, (_, i) => i + 1);
  const set = new Set([1, pages, page - 1, page, page + 1].filter(n => n >= 1 && n <= pages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  sorted.forEach((n, i) => { if (i && n - sorted[i - 1] > 1) out.push('…'); out.push(n); });
  return out;
}

export function Pager({page, pageSize, total, onPage}: {page: number; pageSize: number; total: number; onPage: (p: number) => void}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const [jumpError, setJumpError] = useState('');
  return <nav className="pager" aria-label="ページ">
    <button type="button" aria-label="前のページ" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16}/></button>
    {pageList(page, pages).map((n, i) => n === '…'
      ? <span key={'gap' + i} className="pager-gap">…</span>
      : <button type="button" key={n} className={n === page ? 'current' : ''} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}>{n}</button>)}
    <button type="button" aria-label="次のページ" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight size={16}/></button>
    {pages > 7 && <form className="pager-jump" noValidate onSubmit={e => {
      e.preventDefault();
      const input = e.currentTarget.elements.namedItem('page') as HTMLInputElement;
      const n = Number(input.value.normalize('NFKC'));
      if (!Number.isInteger(n) || n < 1 || n > pages) { setJumpError(`1〜${pages}のページ番号を入力してください`); return; }
      setJumpError(''); onPage(n); input.value = '';
    }}><input name="page" inputMode="numeric" aria-label="ページ番号" aria-invalid={jumpError ? true : undefined} placeholder={`/${pages}`}
      onChange={() => setJumpError('')}/><button type="submit">移動</button>
      {jumpError && <span className="pager-error" role="alert">{jumpError}</span>}</form>}
  </nav>;
}

function PrefsDialog<T>({columns, prefs, onSave, onClose}: {columns: Column<T>[]; prefs: TablePrefs; onSave: (p: TablePrefs) => void; onClose: () => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(prefs);
  const [dragId, setDragId] = useState<string | null>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const byId = (id: string) => columns.find(c => c.id === id)!;
  const move = (id: string, to: number) => setDraft(d => {
    const order = d.order.filter(x => x !== id);
    order.splice(Math.max(0, Math.min(to, order.length)), 0, id);
    return {...d, order};
  });
  const toggle = (id: string) => setDraft(d => ({...d, hidden: d.hidden.includes(id) ? d.hidden.filter(x => x !== id) : [...d.hidden, id]}));
  return <dialog ref={ref} className="prefs-dialog" onCancel={onClose} aria-labelledby="prefs-title">
    <div className="dialog-header"><h2 id="prefs-title">表示設定</h2></div>
    <div className="prefs-body">
      <fieldset>
        <legend>文字サイズ</legend>
        {TEXT_SIZES.map(([v, label]) => <label key={v} className="prefs-radio">
          <input type="radio" name="text-size" checked={draft.textSize === v} onChange={() => setDraft(d => ({...d, textSize: v}))}/>{label}</label>)}
      </fieldset>
      <fieldset>
        <legend>表示件数</legend>
        {PAGE_SIZES.map(n => <label key={n} className="prefs-radio">
          <input type="radio" name="page-size" checked={draft.pageSize === n} onChange={() => setDraft(d => ({...d, pageSize: n}))}/>{n}件</label>)}
      </fieldset>
      <fieldset>
        <legend>列</legend>
        <ol className="prefs-columns">{draft.order.map((id, i) => {
          const c = byId(id);
          return <li key={id} draggable onDragStart={() => setDragId(id)} onDragEnd={() => setDragId(null)}
            onDragOver={e => { e.preventDefault(); if (dragId && dragId !== id) move(dragId, i); }}
            className={dragId === id ? 'dragging' : ''}>
            <GripVertical size={16} className="grip" aria-hidden/>
            <label><input type="checkbox" checked={!draft.hidden.includes(id)} disabled={c.required} onChange={() => toggle(id)}/>{c.label}</label>
            <button type="button" aria-label={`${c.label}を上へ`} disabled={i === 0} onClick={() => move(id, i - 1)}><ArrowUp size={14}/></button>
            <button type="button" aria-label={`${c.label}を下へ`} disabled={i === draft.order.length - 1} onClick={() => move(id, i + 1)}><ArrowDown size={14}/></button>
          </li>;
        })}</ol>
      </fieldset>
    </div>
    <div className="dialog-footer">
      <button type="button" onClick={() => setDraft(defaults(columns))}>初期設定に戻す</button>
      <span/>
      <button type="button" onClick={onClose}>キャンセル</button>
      <button type="button" className="primary" onClick={() => { onSave(draft); onClose(); }}>確定</button>
    </div>
  </dialog>;
}

export function PrefsButton<T>({columns, prefs, onChange}: {columns: Column<T>[]; prefs: TablePrefs; onChange: (p: TablePrefs) => void}) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="icon-button prefs-button" aria-label="表示設定" onClick={() => setOpen(true)}><Settings size={18}/></button>
    {open && <PrefsDialog columns={columns} prefs={prefs} onSave={onChange} onClose={() => setOpen(false)}/>}
  </>;
}

export function DataTable<T extends {id: string}>({columns, prefs, rows, sort, onSort, onOpen, onWidthsChange, page, total, onPage, emptyState}: {
  columns: Column<T>[]; prefs: TablePrefs; rows: T[]; sort: string; onSort: (s: string) => void;
  page: number; total: number; onPage: (p: number) => void; emptyState?: ReactNode;
  onOpen?: (row: T) => void; onWidthsChange: (widths: TablePrefs['widths']) => void;
}) {
  const table = useRef<HTMLTableElement>(null);
  const [draft, setDraft] = useState<TablePrefs['widths'] | null>(null);
  const drag = useRef<{pointer: number; x: number; id: string; widths: TablePrefs['widths']} | null>(null);
  const shown = prefs.order.map(id => columns.find(c => c.id === id)!).filter(c => c && !prefs.hidden.includes(c.id));
  const widths = draft ?? prefs.widths;
  const sized = shown.some(c => widths[c.id] !== undefined);
  const weightTotal = shown.reduce((sum, c) => sum + (c.widthWeight ?? 0), 0);
  const widthFor = (id: string) => widths[id] ?? 160;
  const measuredWidths = () => {
    const measured = {...prefs.widths};
    for (const cell of table.current?.querySelectorAll<HTMLTableCellElement>('th[data-width-column]') ?? []) {
      measured[cell.dataset.widthColumn!] = columnWidth(cell.getBoundingClientRect().width);
    }
    return measured;
  };
  const finish = () => { drag.current = null; setDraft(null); };

  const offset = (page - 1) * prefs.pageSize;
  return <>
    <div className="table-wrap">
      <table ref={table} className={'live-table text-' + prefs.textSize + (onOpen ? ' has-row-action' : '') + (sized ? ' sized-columns' : '') + (weightTotal ? ' weighted-columns' : '')}
        style={sized ? {'--table-width': shown.reduce((sum, c) => sum + widthFor(c.id), 0) + 'px'} as CSSProperties : undefined}>
        {(sized || weightTotal > 0) && <colgroup>{shown.map(c => (
          <col key={c.id} style={{width: sized ? widthFor(c.id) : ((c.widthWeight ?? 0) / weightTotal * 100) + '%'}}/>
        ))}</colgroup>}
        <thead><tr>{shown.map(c => <SortHeader key={c.id} col={c} sort={sort} onSort={onSort}>
          <button type="button" className="column-resize" aria-label={c.label + 'の列幅を調整'}
            title="ドラッグまたは左右キーで列幅を調整"
            onPointerDown={e => {
              if (e.button !== 0 || drag.current) return;
              const widths = measuredWidths();
              drag.current = {pointer: e.pointerId, x: e.clientX, id: c.id, widths};
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={e => {
              const active = drag.current;
              if (active?.pointer === e.pointerId && Math.abs(e.clientX - active.x) >= 2) {
                setDraft({...active.widths, [active.id]: columnWidth(active.widths[active.id] + e.clientX - active.x)});
              }
            }}
            onPointerUp={e => {
              const active = drag.current;
              if (active?.pointer !== e.pointerId) return;
              if (Math.abs(e.clientX - active.x) >= 2) {
                onWidthsChange({...active.widths, [active.id]: columnWidth(active.widths[active.id] + e.clientX - active.x)});
              }
              finish();
            }}
            onPointerCancel={e => { if (drag.current?.pointer === e.pointerId) finish(); }}
            onLostPointerCapture={e => { if (drag.current?.pointer === e.pointerId) finish(); }}
            onKeyDown={e => {
              if (drag.current || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
              e.preventDefault();
              const widths = measuredWidths();
              onWidthsChange({...widths, [c.id]: columnWidth(widths[c.id] + (e.key === 'ArrowLeft' ? -10 : 10))});
            }}/>
        </SortHeader>)}</tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.id} onClick={onOpen && (() => onOpen(r))}>
            {shown.map(c => <td key={c.id} data-label={c.label} data-col={c.id} className={c.className}>{c.render(r)}</td>)}
          </tr>
        ))}</tbody>
      </table>
      {!rows.length && emptyState}
    </div>
    {rows.length > 0 && total > 0 && <div className="table-footer">
      <span>{offset + 1}–{offset + rows.length} / {total}件</span>
      <Pager page={page} pageSize={prefs.pageSize} total={total} onPage={nextPage => {
        onPage(nextPage);
        window.scrollTo({top: 0});
      }}/>
    </div>}
  </>;
}
