// 売上・請求 (X2, read-only): the 請求一覧 plan next to what MF クラウド billed.
import {useEffect, useState, type ReactNode} from 'react';
import {Search} from 'lucide-react';
import {DataTable, Pager, PrefsButton, useTablePrefs, type Column, type TablePrefs} from './DataTable';
import {
  api, query, ApiError,
  type Session, type BillingMonth, type PropertyBilling, type Reconciliation, type ReconStatus, type ReconRow, type SalesInvoice, type Page, type BillingLine,
} from './api';

export const reconLabels: Record<ReconStatus, string> = {match: '一致', unbilled: '未請求', unplanned: '予定外', diff: '金額差'};
const reconClass: Record<ReconStatus, string> = {match: 'green', unbilled: 'amber', unplanned: 'neutral', diff: 'amber'};
const kindLabels: Record<string, string> = {contract: '約定', spot: '臨時', create: 'クリエイト', construction: '工事', bag: '指定袋', other: 'その他'};
const yen = (n: number | null | undefined) => n == null ? '' : n.toLocaleString('ja-JP');
const ym = (m: string) => `${Number(m.slice(5))}月`;
const ymLong = (m: string) => `${m.slice(0, 4)}年${Number(m.slice(5))}月`;

export function ReconBadge({status}: {status?: ReconStatus}) {
  return status ? <span className={'badge ' + reconClass[status]}>{reconLabels[status]}</span> : null;
}

function useApi<T>(session: Session, path: string | null, onAuthError?: () => void) {
  const [result, setResult] = useState<{path: string; session: Session; data: T} | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setLoading(true); setError('');
    api<T>(session, 'GET', path)
      .then(d => { if (live) setResult({path, session, data: d}); })
      .catch(err => {
        if (!live) return;
        if (err instanceof ApiError && err.status === 401) onAuthError?.();
        setResult(null);
        setError(err instanceof ApiError ? err.message : '読み込みに失敗しました。');
      })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [session, path]); // eslint-disable-line react-hooks/exhaustive-deps
  const previous = result?.session === session ? result : null;
  return {data: previous?.path === path ? previous.data : null, previousData: previous?.data, error, loading};
}

function Section({title, children}: {title: string; children: ReactNode}) {
  return <section className="ledger-section"><h3>{title}</h3>{children}</section>;
}

/** The property's 請求一覧 lines with plan and MF billed per month (契約・請求 tab). */
export function PropertyBillingSections({session, propertyId, fallback}: {session: Session; propertyId: string; fallback: BillingLine[]}) {
  const {data, error, loading} = useApi<PropertyBilling>(session, `/api/v1/properties/${propertyId}/billing`);
  if (error) return <Section title="請求一覧と請求（MF）"><p className="error">{error}</p></Section>;
  if (!data) return <Section title="請求一覧と請求（MF）"><p className="muted">{loading ? '読み込み中…' : ''}</p></Section>;
  if (!data.lines.length && !data.invoices.length) return <Section title="請求一覧"><p className="muted">{fallback.length ? '契約行 未作成' : '未登録'}</p></Section>;
  const imported = new Set(data.months.map(m => m.month));
  const open = new Set(data.months.filter(m => !m.final).map(m => m.month));
  const months = data.lines[0]?.months.map(m => m.month) ?? [];
  return <>
    <Section title="請求一覧と請求（MF）">
      <div className="table-wrap"><table className="ledger-table money recon-table">
        <thead><tr><th>業務項目</th><th>品目コード</th><th>部署</th><th>実施月</th><th>請求月</th>
          {months.map(m => <th key={m} className={imported.has(m) ? 'imported' : ''}>{ym(m)}{open.has(m) && <small>未確定</small>}</th>)}</tr></thead>
        <tbody>{data.lines.map(l => <tr key={l.id}>
          <td>{l.serviceName}{l.isTs && <small>TS</small>}{l.cancelledOn && <small>解約 {l.cancelledOn.slice(0, 10)}</small>}</td>
          <td>{l.itemCode}{l.sharedCode && <small>コード重複</small>}</td>
          <td>{l.codeDepartment}</td><td>{l.workMonths}</td><td>{l.billingRule}</td>
          {l.months.map(m => <td key={m.month} className={m.status ? 'recon-' + m.status : ''} title={m.status ? reconLabels[m.status] : undefined}>
            {m.planned != null ? yen(m.planned) : m.note ?? ''}
            {imported.has(m.month) && (m.billed != null || m.status) && <small>{m.billed != null ? yen(m.billed) : '—'}</small>}
          </td>)}
        </tr>)}</tbody>
      </table></div>
      {data.months.length > 0 && <p className="recon-legend">
        <span>上: 請求一覧　下: MF</span>
        {(['diff', 'unbilled', 'unplanned'] as ReconStatus[]).map(s => <span key={s} className={'recon-' + s}>{reconLabels[s]}</span>)}
      </p>}
    </Section>
    <Section title="請求明細（MF）">
      {data.invoices.length ? <div className="table-wrap"><table className="ledger-table">
        <thead><tr><th>計上月</th><th>請求書番号</th><th>品名</th><th>品目コード</th><th className="num">金額（税抜）</th><th>詳細</th></tr></thead>
        <tbody>{data.invoices.map((v, i) => <tr key={i}>
          <td>{ymLong(v.bookedOn.slice(0, 7))}{!v.final && <small>未確定</small>}</td><td>{v.invoiceNo}</td><td>{v.itemName}</td>
          <td>{v.itemCode}</td><td className="num">{yen(v.amount)}</td><td>{v.detail}</td></tr>)}</tbody>
      </table></div> : <p className="muted">未登録</p>}
    </Section>
  </>;
}

type ReconItem = ReconRow & {id: string};
const statusOrder: ReconStatus[] = ['diff', 'unbilled', 'unplanned', 'match'];

const reconColumns: Column<ReconItem>[] = [
  {id: 'code', widthWeight: 9, label: '品目コード', sortKey: 'code', render: r => <>{r.itemCode}{!r.contractLineId && r.kind !== 'contract' && <small>{kindLabels[r.kind] ?? r.kind}</small>}</>},
  {id: 'property', widthWeight: 16, label: '物件', sortKey: 'property', render: r => r.propertyName},
  {id: 'customer', widthWeight: 15, label: '取引先', sortKey: 'customer', render: r => r.customerName},
  {id: 'name', widthWeight: 18, label: '業務項目 / 品名', sortKey: 'name', render: r => r.name},
  {id: 'department', widthWeight: 6, label: '部署', sortKey: 'department', render: r => r.department},
  {id: 'planned', widthWeight: 8, label: '請求一覧', sortKey: 'planned', className: 'num', render: r => r.planned != null ? yen(r.planned) : r.planNote ?? ''},
  {id: 'billed', widthWeight: 7, label: 'MF', sortKey: 'billed', className: 'num', render: r => yen(r.billed)},
  {id: 'diff', widthWeight: 7, label: '差額', sortKey: 'diff', className: 'num', render: r => r.status === 'match' ? '' : yen(r.diff)},
  {id: 'invoices', widthWeight: 8, label: '請求書番号', sortKey: 'invoices', render: r => r.invoiceNos.join('、')},
  {id: 'status', widthWeight: 6, label: '状態', sortKey: 'status', required: true, render: r => <ReconBadge status={r.status}/>},
];


const invoiceColumns: Column<SalesInvoice>[] = [
  {id: 'number', widthWeight: 9, label: '請求書番号', sortKey: 'number', required: true, render: v => v.invoiceNo},
  {id: 'customer', widthWeight: 16, label: '取引先', sortKey: 'customer', render: v => v.customerName},
  {id: 'subject', widthWeight: 22, label: '件名', sortKey: 'subject', render: v => v.subject},
  {id: 'date', widthWeight: 10, label: '請求日', sortKey: 'date', render: v => v.invoiceDate.slice(0, 10)},
  {id: 'tags', widthWeight: 13, label: 'タグ', sortKey: 'tags', render: v => v.tags.join('、')},
  {id: 'subtotal', widthWeight: 9, label: '小計', sortKey: 'subtotal', className: 'num', render: v => yen(v.subtotal)},
  {id: 'total', widthWeight: 9, label: '合計', sortKey: 'total', className: 'num', render: v => yen(v.total)},
  {id: 'lines', widthWeight: 6, label: '明細', sortKey: 'lines', className: 'num', render: v => yen(v.lines)},
  {id: 'unlinked', widthWeight: 6, label: '未照合', sortKey: 'unlinked', className: 'num', render: v => v.unlinked || ''},
];

function useBillingList<T, R extends {total: number}>(
  session: Session, path: string | null, params: Record<string, string>, onAuthError: () => void,
  storageKey: string, columns: Column<T>[], defaultSort = '', previousOrder?: string[],
) {
  const [prefs, setPrefs] = useTablePrefs(storageKey, columns, previousOrder);
  const [sort, setSort] = useState('');
  const scope = query({...params, sort, limit: prefs.pageSize});
  const [cursor, setCursor] = useState({scope, page: 1});
  const page = cursor.scope === scope ? cursor.page : 1;
  const offset = (page - 1) * prefs.pageSize;
  const response = useApi<R>(session, path && path + query({...params, sort: sort || defaultSort, limit: prefs.pageSize, offset}), onAuthError);

  useEffect(() => {
    if (cursor.scope !== scope) {
      setCursor({scope, page: 1});
      return;
    }
    if (!response.data) return;
    const lastPage = Math.max(1, Math.ceil(response.data.total / prefs.pageSize));
    if (page > lastPage) setCursor({scope, page: lastPage});
  }, [response.data, cursor.scope, page, scope, prefs.pageSize]);

  return {
    ...response, page, offset, sort, prefs, setPrefs, setSort,
    onPage: (page: number) => setCursor({scope, page}),
  };
}

function BillingTable<T extends {id: string}>({
  columns, rows, total, prefs, onPrefs, sort, onSort, page, onPage, loading, error,
}: {
  columns: Column<T>[]; rows: T[]; total: number; prefs: TablePrefs; onPrefs: (p: TablePrefs) => void;
  sort: string; onSort: (s: string) => void; page: number; onPage: (p: number) => void; loading: boolean; error: string;
}) {
  return <>
    <div className="toolbar">
      <span className="count">{loading ? '読み込み中…' : `${total}件`}</span>
      {total > 0 && <Pager page={page} pageSize={prefs.pageSize} total={total} onPage={onPage}/>}
      <PrefsButton columns={columns} prefs={prefs} onChange={onPrefs}/>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    <DataTable columns={columns} prefs={prefs} rows={rows} sort={sort} onSort={onSort}
      onWidthsChange={widths => onPrefs({...prefs, widths})} page={page} total={total} onPage={onPage}
      emptyState={!loading && !error && <div className="empty"><p>該当なし</p></div>}/>
  </>;
}

/** 売上・請求 page: one month of plan vs billed, and that month's MF invoices. */
export function LiveBilling({session, onAuthError, onOpenProperty}: {session: Session; onAuthError: () => void; onOpenProperty: (code: string) => void}) {
  const months = useApi<BillingMonth[]>(session, '/api/v1/billing/months', onAuthError);
  const [month, setMonth] = useState('');
  const [view, setView] = useState<'recon' | 'invoices'>('recon');
  const [status, setStatus] = useState<ReconStatus | ''>('');
  const [q, setQ] = useState('');
  useEffect(() => { if (!month && months.data?.length) setMonth(months.data[0].month); }, [months.data, month]);
  const key = q.trim();
  const recon = useBillingList<ReconItem, Reconciliation>(session, month && view === 'recon' ? '/api/v1/billing/reconciliation' : null,
    {month, status, q: key}, onAuthError, 'cbs-table-billing-reconciliation', reconColumns, 'status', ['status', 'property', 'customer', 'code', 'name', 'department', 'planned', 'billed', 'diff', 'invoices']);
  const invoices = useBillingList<SalesInvoice, Page<SalesInvoice>>(session, month && view === 'invoices' ? '/api/v1/sales-invoices' : null,
    {month, q: key}, onAuthError, 'cbs-table-billing-invoices', invoiceColumns);
  const rows = (recon.data?.items ?? []).map((row, i) => ({...row, id: row.contractLineId ?? String(recon.offset + i)}));
  // Status counts describe the whole month, even when a filtered page is loading.
  const reconCounts = recon.previousData?.month === month ? recon.previousData.counts : undefined;
  const current = months.data?.find(m => m.month === month);
  const total = Object.values(reconCounts ?? {}).reduce((a, b) => a + (b ?? 0), 0);

  return <section className="card list-card">
    <div className="toolbar">
      <select aria-label="計上月" value={month} onChange={e => setMonth(e.target.value)}>
        {(months.data ?? []).map(m => <option key={m.month} value={m.month}>{ymLong(m.month)}{m.final ? '' : '（未確定）'}</option>)}
      </select>
      <div className="segmented">
        <button className={view === 'recon' ? 'selected' : ''} onClick={() => setView('recon')}>照合</button>
        <button className={view === 'invoices' ? 'selected' : ''} onClick={() => setView('invoices')}>請求書</button>
      </div>
      <label className="search text-small"><Search size={16}/><input aria-label="検索" placeholder="物件名・取引先・コード" value={q} onChange={e => setQ(e.target.value)}/></label>
      {current && <span className="count">{current.invoices}件 ・ ¥{yen(current.amount)}（税抜）</span>}
    </div>
    {months.error && <p className="error">{months.error}</p>}
    {months.data && !months.data.length && <div className="empty"><h3>MF の請求書 未登録</h3></div>}
    {view === 'recon' && month && <>
      <div className="segmented status-filter">
        <button className={status === '' ? 'selected' : ''} onClick={() => setStatus('')}>すべて <small>{total}</small></button>
        {statusOrder.map(s =>
          <button key={s} className={status === s ? 'selected' : ''} onClick={() => setStatus(s)}>{reconLabels[s]} <small>{reconCounts?.[s] ?? 0}</small></button>)}
      </div>
      <BillingTable key="recon" columns={reconColumns.map(column => column.id === 'property' ? {
        ...column,
        render: (r: ReconItem) => r.propertyCode
          ? <><button type="button" className="row-title" onClick={() => onOpenProperty(r.propertyCode!)}>{r.propertyName ?? r.propertyCode}</button><small>{r.propertyCode}</small></>
          : <span className="muted">—</span>,
      } : column)} rows={rows} total={recon.data?.total ?? 0}
        prefs={recon.prefs} onPrefs={recon.setPrefs} sort={recon.sort} onSort={recon.setSort}
        page={recon.page} onPage={recon.onPage} loading={recon.loading} error={recon.error}/>
    </>}
    {view === 'invoices' && month &&
      <BillingTable key="invoices" columns={invoiceColumns} rows={invoices.data?.items ?? []} total={invoices.data?.total ?? 0}
        prefs={invoices.prefs} onPrefs={invoices.setPrefs} sort={invoices.sort} onSort={invoices.setSort}
        page={invoices.page} onPage={invoices.onPage} loading={invoices.loading} error={invoices.error}/>}

  </section>;
}

/** 自動化: placeholder until the automation work starts. */
