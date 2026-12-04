// 売上・請求 (X2, read-only): the 請求一覧 plan next to what MF クラウド billed.
import {useEffect, useState, type ReactNode} from 'react';
import {Search} from 'lucide-react';
import {
  api, query, ApiError,
  type Session, type BillingMonth, type PropertyBilling, type Reconciliation, type ReconStatus, type SalesInvoice, type Page, type BillingLine,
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
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setLoading(true); setError('');
    api<T>(session, 'GET', path)
      .then(d => { if (live) setData(d); })
      .catch(err => {
        if (!live) return;
        if (err instanceof ApiError && err.status === 401) onAuthError?.();
        setData(null);
        setError(err instanceof ApiError ? err.message : '読み込みに失敗しました。');
      })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [session, path]); // eslint-disable-line react-hooks/exhaustive-deps
  return {data, error, loading};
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

/** 売上・請求 page: one month of plan vs billed, and that month's MF invoices. */
export function LiveBilling({session, onAuthError, onOpenProperty}: {session: Session; onAuthError: () => void; onOpenProperty: (code: string) => void}) {
  const months = useApi<BillingMonth[]>(session, '/api/v1/billing/months', onAuthError);
  const [month, setMonth] = useState('');
  const [view, setView] = useState<'recon' | 'invoices'>('recon');
  const [status, setStatus] = useState<ReconStatus | ''>('');
  const [q, setQ] = useState('');
  useEffect(() => { if (!month && months.data?.length) setMonth(months.data[0].month); }, [months.data, month]);
  const recon = useApi<Reconciliation>(session, month && view === 'recon' ? '/api/v1/billing/reconciliation' + query({month}) : null, onAuthError);
  const invoices = useApi<Page<SalesInvoice>>(session, month && view === 'invoices' ? '/api/v1/sales-invoices' + query({month}) : null, onAuthError);
  const key = q.trim().toLowerCase();
  const hit = (...v: (string | null | undefined)[]) => !key || v.some(s => s?.toLowerCase().includes(key));
  const order: ReconStatus[] = ['diff', 'unbilled', 'unplanned', 'match'];
  const rows = (recon.data?.items ?? []).filter(r => (!status || r.status === status) && hit(r.propertyName, r.propertyCode, r.customerName, r.itemCode, r.name))
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  const invRows = (invoices.data?.items ?? []).filter(v => hit(v.invoiceNo, v.customerName, v.subject));
  const current = months.data?.find(m => m.month === month);
  const total = recon.data ? Object.values(recon.data.counts).reduce((a, b) => a + (b ?? 0), 0) : 0;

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
        {order.map(s =>
          <button key={s} className={status === s ? 'selected' : ''} onClick={() => setStatus(s)}>{reconLabels[s]} <small>{recon.data?.counts[s] ?? 0}</small></button>)}
      </div>
      {recon.error && <p className="error">{recon.error}</p>}
      <div className="table-wrap"><table className="recon-list">
        <thead><tr><th>状態</th><th>物件</th><th>取引先</th><th>品目コード</th><th>業務項目 / 品名</th><th>部署</th><th className="num">請求一覧</th><th className="num">MF</th><th className="num">差額</th><th>請求書番号</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={(r.contractLineId ?? '') + i}>
          <td><ReconBadge status={r.status}/></td>
          <td>{r.propertyCode ? <button className="row-title" onClick={() => onOpenProperty(r.propertyCode!)}>{r.propertyName}</button> : <span className="muted">—</span>}
            {r.propertyCode && <small>{r.propertyCode}</small>}</td>
          <td>{r.customerName}</td>
          <td>{r.itemCode}{!r.contractLineId && r.kind !== 'contract' && <small>{kindLabels[r.kind] ?? r.kind}</small>}</td>
          <td className="wrap">{r.name}</td><td>{r.department}</td>
          <td className="num">{r.planned != null ? yen(r.planned) : r.planNote ?? ''}</td>
          <td className="num">{yen(r.billed)}</td>
          <td className="num">{r.status === 'match' ? '' : yen(r.diff)}</td>
          <td>{r.invoiceNos.join('、')}</td>
        </tr>)}</tbody>
      </table>
        {recon.data && !rows.length && <div className="empty"><p>該当なし</p></div>}
        {recon.loading && !recon.data && <div className="empty"><p>読み込み中…</p></div>}
      </div>
    </>}
    {view === 'invoices' && month && <div className="table-wrap">
      {invoices.error && <p className="error">{invoices.error}</p>}
      <table className="recon-list">
        <thead><tr><th>請求書番号</th><th>取引先</th><th>件名</th><th>請求日</th><th>タグ</th><th className="num">小計</th><th className="num">合計</th><th className="num">明細</th><th className="num">未照合</th></tr></thead>
        <tbody>{invRows.map(v => <tr key={v.id}>
          <td>{v.invoiceNo}</td><td>{v.customerName}</td><td className="wrap">{v.subject}</td>
          <td>{v.invoiceDate.slice(0, 10)}</td><td className="wrap">{v.tags.join('、')}</td>
          <td className="num">{yen(v.subtotal)}</td><td className="num">{yen(v.total)}</td><td className="num">{v.lines}</td><td className="num">{v.unlinked || ''}</td>
        </tr>)}</tbody>
      </table>
      {invoices.loading && !invoices.data && <div className="empty"><p>読み込み中…</p></div>}
    </div>}
  </section>;
}

/** 自動化: placeholder until the automation work starts. */
export function LiveAutomation() {
  return <section className="card"><div className="empty"><h3>自動化</h3><p>準備中</p></div></section>;
}
