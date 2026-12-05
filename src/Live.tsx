import {isStaging} from './auth-config';
// Screens backed by the real API: 物件 and 取引先 (login is Auth0, see session.ts).
// Plain Japanese, large touch targets, one action per button.
import {useEffect, useRef, useState} from 'react';
import {DataTable, Pager, PrefsButton, useTablePrefs, type Column} from './DataTable';
import {LedgerOverview, ManagementSchedule, MapEmbed, ContractBilling, CostsVendors, QuotesOrders} from './PropertyTabs';
import {Search, Download, Plus, ChevronRight, X, Building2, RefreshCw} from 'lucide-react';
import {
  api, downloadCsv, query, ApiError,
  type Session, type Lookups, type Page, type PropertyRow, type PropertyDetail, type PartyRow, type PartyDetail, type HistoryEntry,
} from './api';

export const statusLabels: Record<string, string> = {active: '稼働中', needs_review: '要確認', ended: '終了'};

const fieldLabels: Record<string, string> = {
  propertyCode: '物件コード', name: '名称', customerId: '取引先', departmentId: '部署', ownerId: '当社担当',
  status: '状態', address: '所在地', aliases: '別名', ledgerNotes: '特記事項', isCustomer: '顧客', isVendor: '業者', billingNote: '請求・入金メモ',
};
const actionLabels: Record<string, string> = {create: '登録', update: '更新'};

function StatusBadge({value}: {value: string}) {
  const cls = value === 'needs_review' ? 'amber' : value === 'active' ? 'green' : 'neutral';
  return <span className={'badge ' + cls}>{statusLabels[value] || value}</span>;
}

function fmtDate(iso: string | null) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('ja-JP', {timeZone: 'Asia/Tokyo'});
}

function show(v: unknown) {
  if (v === null || v === undefined || v === '') return '（空欄）';
  if (Array.isArray(v)) return v.length ? v.join('、') : '（なし）';
  if (typeof v === 'boolean') return v ? 'はい' : 'いいえ';
  return String(v);
}

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function History({items, lookups}: {items: HistoryEntry[]; lookups: Lookups | null}) {
  if (!items.length) return <p className="muted">履歴なし</p>;
  const lists: Record<string, Lookups['people'] | undefined> = {departmentId: lookups?.departments, ownerId: lookups?.people, customerId: lookups?.customers};
  const label = (k: string, v: unknown) => k === 'status' ? statusLabels[String(v)] ?? v : lists[k]?.find(o => o.id === v)?.name ?? v;
  return <div>{items.map((h, i) => (
    <div className="history" key={i}>
      <strong>{actionLabels[h.action] || h.action}</strong>
      <small>{h.at}{h.actorName ? ` · ${h.actorName}` : ''}</small>
      {Object.entries(h.diff || {}).map(([k, c]) => (
        <p key={k}>{fieldLabels[k] || k}：{show(label(k, c.before))} → {show(label(k, c.after))}</p>
      ))}
    </div>
  ))}</div>;
}

// --- shared dialog shell ---------------------------------------------------------

function Dialog({open, onClose, children}: {open: boolean; onClose: () => void; children: React.ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal();
    if (!open) ref.current?.close();
  }, [open]);
  return <dialog ref={ref} onCancel={onClose}>{open && children}</dialog>;
}

type Common = {session: Session; lookups: Lookups | null; onAuthError: () => void; notify: (m: string) => void};

function useList<T>(session: Session, path: string, deps: unknown[], onAuthError: () => void) {
  const [data, setData] = useState<Page<T> | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    api<Page<T>>(session, 'GET', path)
      .then(d => { if (live) { setData(d); setError(''); } })
      .catch(err => {
        if (!live) return;
        if (err instanceof ApiError && err.status === 401) onAuthError();
        setError(err instanceof ApiError ? err.message : '読み込みに失敗しました。');
      })
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [path, tick, ...deps]);
  return {data, error, loading, reload: () => setTick(t => t + 1)};
}

// --- 物件 -------------------------------------------------------------------------

type PropertyForm = {name: string; aliasesText: string; customerId: string; departmentId: string; ownerId: string; status: string; address: string; notes: string};

// The 特記事項 belong to the 物件台帳, which several properties can share.
function notesLabel(p: PropertyDetail) {
  const others = (p.ledger?.properties ?? []).filter(x => x.id !== p.id).map(x => x.propertyCode);
  return others.length ? `特記事項（${others.join('、')} と共通）` : '特記事項';
}

function toForm(p: PropertyDetail | null, defaultDept: string): PropertyForm {
  return {
    name: p?.name ?? '', aliasesText: (p?.aliases ?? []).join('\n'), customerId: p?.customerId ?? '',
    departmentId: p?.departmentId ?? defaultDept, ownerId: p?.ownerId ?? '', status: p?.status ?? 'active',
    address: p?.address ?? '', notes: p?.ledger?.notes ?? '',
  };
}


// 作業手順書 (CBS's 日常清掃作業手順書). No data yet: this shows the sheet's
// fields so CBS can see where each item will go. Fields we already hold
// (物件名, 取引先, 当社担当) are filled from 基本情報; the rest are empty
// until the schema for procedures is agreed.
function WorkProcedure({p}: {p: PropertyDetail}) {
  const l = p.ledger;
  const blank = <span className="muted">未登録</span>;
  const head: [string, React.ReactNode][] = [
    ['現場名', p.name], ['得意先名', p.customerName || blank], ['所在地', l?.address || blank], ['連絡先', l?.customerTel || blank],
    ['担当者（得意先）', l?.customerContact || blank], ['当社担当', p.ownerName || blank], ['出勤日', blank], ['作業員', blank],
    ['A 勤務時間（月〜土）', blank], ['B 勤務時間（日）', blank], ['詰所', blank], ['作成日', blank],
  ];
  const rows = Array.from({length: 4});
  return <div className="procedure">
    <div className="field-grid">{head.map(([k, v]) =>
      <label key={k}><span>{k}</span><div className="field-value">{v}</div></label>)}</div>
    {(['A', 'B'] as const).map(g => <section key={g} className="procedure-steps">
      <h3>{g} 作業内容{g === 'A' ? '（月〜土）' : '（日）'}</h3>
      <div className="table-wrap"><table>
        <thead><tr><th>時間</th><th>作業階</th><th>作業場所</th><th>作業内容</th></tr></thead>
        <tbody>{rows.map((_, i) => <tr key={i}><td/><td/><td/><td/></tr>)}</tbody>
      </table></div>
    </section>)}
  </div>;
}

const propertyColumns: Column<PropertyRow>[] = [
  {id: 'code', label: '物件コード', sortKey: 'code', render: p => p.propertyCode},
  {id: 'name', label: '物件名', sortKey: 'name', required: true, render: p => <>
    <button className="row-title" onClick={e => { e.stopPropagation(); (e.currentTarget.closest('tr') as HTMLElement | null)?.click(); }}>{p.name}</button>
    {p.aliases.length > 0 && <small>別名：{p.aliases.join('、')}</small>}</>},
  {id: 'customer', label: '取引先', sortKey: 'customer', render: p => p.customerName || '未設定'},
  {id: 'department', label: '部署', sortKey: 'department', render: p => p.departmentName || '未設定'},
  {id: 'owner', label: '当社担当', sortKey: 'owner', render: p => p.ownerName || '未設定'},
  {id: 'status', label: '状態', sortKey: 'status', render: p => <StatusBadge value={p.status}/>},
  {id: 'updated', label: '最終更新', sortKey: 'updated', hidden: true, render: p => fmtDate(p.updatedAt)},
];

export function LiveProperties({session, lookups, branch, onAuthError, notify, initialQ = ''}: Common & {branch: string; initialQ?: string}) {
  const [q, setQ] = useState(initialQ);
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('');
  const [page, setPage] = useState(1);
  const [prefs, setPrefs] = useTablePrefs('cbs-table-properties-v2', propertyColumns);
  const dq = useDebounced(q);
  useEffect(() => setPage(1), [dq, status, branch, sort, prefs.pageSize]);
  // A full 物件コード finds the property in any branch.
  const params = {q: dq, status, sort, branch: /^p-?\d{6}$/i.test(dq.trim()) ? '' : branch};
  const {data, error, loading, reload} = useList<PropertyRow>(session, '/api/v1/properties' + query({...params, limit: prefs.pageSize, offset: (page - 1) * prefs.pageSize}), [session], onAuthError);

  const [openId, setOpenId] = useState<string | null>(null); // '' = new
  const [detail, setDetail] = useState<PropertyDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<PropertyForm>(toForm(null, ''));
  const [formError, setFormError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('基本情報');

  const branchDepts = (lookups?.departments ?? []).filter(d => !branch || d.group === branch);

  async function openProperty(id: string) {
    setOpenId(id); setDetail(null); setEditing(false); setFormError(''); setConflict(false); setTab('基本情報');
    try {
      const d = await api<PropertyDetail>(session, 'GET', `/api/v1/properties/${id}`);
      setDetail(d);
      setForm(toForm(d, ''));
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : '読み込みに失敗しました。');
    }
  }
  function startNew() {
    setOpenId(''); setDetail(null); setEditing(true); setFormError(''); setConflict(false); setTab('基本情報');
    setForm(toForm(null, branchDepts[0]?.id ?? ''));
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) { setFormError('物件名を入力してください。'); return; }
    setSaving(true); setFormError(''); setConflict(false);
    const body = {
      name: form.name, customerId: form.customerId, departmentId: form.departmentId, ownerId: form.ownerId, status: form.status, address: form.address,
      aliases: form.aliasesText.split('\n').map(s => s.trim()).filter(Boolean),
      ...(detail ? {rowVersion: detail.rowVersion} : {}),
      // The 特記事項 belong to a ledger other properties may share: send them only
      // when changed, with the ledger's version, so a stale page cannot overwrite them.
      ...(detail && form.notes !== (detail.ledger?.notes ?? '') ? {ledgerNotes: form.notes, ledgerRowVersion: detail.ledger?.rowVersion ?? 0} : {}),
    };
    try {
      const d = detail
        ? await api<PropertyDetail>(session, 'PATCH', `/api/v1/properties/${detail.id}`, body)
        : await api<PropertyDetail>(session, 'POST', '/api/v1/properties', body);
      setDetail(d); setOpenId(d.id); setForm(toForm(d, '')); setEditing(false);
      notify(detail ? '保存しました' : `登録しました（${d.propertyCode}）`);
      reload();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onAuthError();
      if (err instanceof ApiError && err.status === 409) setConflict(true);
      setFormError(err instanceof ApiError ? err.message : '保存できませんでした。');
    } finally {
      setSaving(false);
    }
  }
  async function exportCsv() {
    try {
      await downloadCsv(session, '/api/v1/properties.csv' + query(params), '物件一覧.csv');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'CSVを作成できませんでした。');
    }
  }
  const set = (k: keyof PropertyForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm({...form, [k]: e.target.value});

  return <>
    <div className="live-actions">
      {!isStaging && <button onClick={exportCsv}><Download size={18}/>CSV出力</button>}
      <button className="primary" onClick={startNew}><Plus size={18}/>物件を登録</button>
    </div>
    <section className="card list-card">
      <div className="toolbar">
        <label className={`search text-${prefs.textSize}`}><Search size={20}/><input aria-label="物件を検索" placeholder="物件名・別名・物件コード・取引先名で検索" value={q} onChange={e => setQ(e.target.value)}/></label>
        <select aria-label="状態で絞り込む" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">すべての状態</option>
          {Object.entries(statusLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <span className="count">{loading ? '検索中…' : `${data?.total ?? 0}件`}</span>
        {data && <Pager page={page} pageSize={prefs.pageSize} total={data.total} onPage={setPage}/>}
        <PrefsButton columns={propertyColumns} prefs={prefs} onChange={setPrefs}/>
      </div>
      {error && <p className="error" role="alert">{error} <button onClick={reload}><RefreshCw size={14}/>再読み込み</button></p>}
      <div className="table-wrap">
        {data && <DataTable columns={propertyColumns} prefs={prefs} rows={data.items} sort={sort} onSort={setSort} onWidthsChange={widths => setPrefs(p => ({...p, widths}))} onOpen={p => openProperty(p.id)}/>}
        {data && !data.items.length && <div className="empty"><Search size={28}/><h3>一致する物件がありません</h3></div>}
      </div>
      {data && data.total > 0 && <div className="table-footer">
        <span>{(page - 1) * prefs.pageSize + 1}–{(page - 1) * prefs.pageSize + data.items.length} / {data.total}件</span>
        <Pager page={page} pageSize={prefs.pageSize} total={data.total} onPage={p => { setPage(p); window.scrollTo({top: 0}); }}/>
      </div>}
    </section>

    <Dialog open={openId !== null} onClose={() => setOpenId(null)}>
      <div className="dialog-header">
        <div><small>{detail ? `${detail.propertyCode} / 物件` : '物件'}</small><h2>{editing ? (detail ? '編集' : '新しい物件を登録') : detail?.name ?? '読み込み中…'}</h2></div>
        <button className="icon-button" aria-label="閉じる" onClick={() => setOpenId(null)}><X/></button>
      </div>
      {detail && !editing && <div className="tabs">{['基本情報', '管理スケジュール', '契約・請求', '支払・業者', '見積・発注', '作業手順書', '更新履歴'].map(t =>
        <button className={tab === t ? 'selected' : ''} key={t} onClick={() => setTab(t)}>{t}</button>)}</div>}
      <form noValidate onSubmit={save}>
        <div className="dialog-body">
          {formError && <p className="error" role="alert">{formError} {conflict && detail &&
            <button type="button" onClick={() => openProperty(detail.id)}><RefreshCw size={14}/>最新の内容を読み込む</button>}</p>}
          {editing ? <div className="field-grid">
            <label className="wide"><span>物件名（必須）</span><input required value={form.name} onChange={set('name')}/></label>
            <label className="wide"><span>別名（請求一覧・発注書などでの呼び方。1行に1つ）</span><textarea rows={3} value={form.aliasesText} onChange={set('aliasesText')}/></label>
            <label className="wide"><span>取引先（請求先）</span><select value={form.customerId} onChange={set('customerId')}>
              <option value="">未設定</option>
              {(lookups?.customers ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
            <label><span>部署</span><select value={form.departmentId} onChange={set('departmentId')}>
              <option value="">未設定</option>
              {(lookups?.departments ?? []).filter(d => d.group === branch || d.id === form.departmentId).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select></label>
            <label><span>当社担当</span><select value={form.ownerId} onChange={set('ownerId')}>
              <option value="">未設定</option>
              {(lookups?.people ?? []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
            <label className="wide"><span>所在地</span><input value={form.address} onChange={set('address')} placeholder={detail?.ledger?.address ?? ''}/></label>
            <label><span>状態</span><select value={form.status} onChange={set('status')}>
              {Object.entries(statusLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></label>
            {detail && <label className="wide"><span>{notesLabel(detail)}</span><textarea rows={8} value={form.notes} onChange={set('notes')}/></label>}
          </div> : !detail ? <p className="muted">読み込み中…</p> : tab === '基本情報' ? <><div className="field-grid">
            {[['物件名', detail.name], ['物件コード', detail.propertyCode], ['別名', detail.aliases.join('、')], ['取引先（請求先）', detail.customerName],
              ['所在地', detail.address ?? detail.ledger?.address ?? ''],
              ['部署', detail.departmentName], ['当社担当', detail.ownerName],
              ['最終更新', fmtDate(detail.updatedAt)]].map(([k, v]) =>
              <label key={k} className={k === '物件名' || k === '別名' || k === '所在地' ? 'wide' : ''}><span>{k}</span><div className="field-value">{v || '未登録'}</div></label>)}
            <label><span>状態</span><div className="field-value"><StatusBadge value={detail.status}/></div></label>
          </div>{(detail.address ?? detail.ledger?.address) && <MapEmbed address={(detail.address ?? detail.ledger?.address)!}/>}<LedgerOverview l={detail.ledger ?? null}/></> : tab === '管理スケジュール' ? <ManagementSchedule l={detail.ledger ?? null}/>
          : tab === '契約・請求' ? <ContractBilling d={detail} session={session}/>
          : tab === '支払・業者' ? <CostsVendors d={detail}/> : tab === '見積・発注' ? <QuotesOrders/>
          : tab === '作業手順書' ? <WorkProcedure p={detail}/> : <History items={detail.history} lookups={lookups}/>}
        </div>
        <div className="dialog-footer">
          <span>{session.personName}</span>
          {editing ? <>
            <button type="button" onClick={() => { if (detail) { setForm(toForm(detail, '')); setEditing(false); setFormError(''); } else setOpenId(null); }}>キャンセル</button>
            <button className="primary" type="submit" disabled={saving}>{saving ? '保存しています…' : '保存する'}</button>
          </> : detail && tab === '基本情報' && <button type="button" className="primary" onClick={() => { setTab('基本情報'); setEditing(true); }}>編集する</button>}
        </div>
      </form>
    </Dialog>
  </>;
}

// --- 取引先 -----------------------------------------------------------------------

type PartyForm = {name: string; aliasesText: string; isCustomer: boolean; isVendor: boolean; billingNote: string};
function toPartyForm(p: PartyRow | null): PartyForm {
  return {
    name: p?.name ?? '', aliasesText: (p?.aliases ?? []).join('\n'), isCustomer: p?.isCustomer ?? true,
    isVendor: p?.isVendor ?? false, billingNote: p?.billingNote ?? '',
  };
}

const kindLabel = (p: PartyRow) => [p.isCustomer && '顧客', p.isVendor && '業者'].filter(Boolean).join('・');

const partyColumns: Column<PartyRow>[] = [
  {id: 'name', label: '会社名', sortKey: 'name', required: true, render: p => <>
    <button className="row-title" onClick={e => { e.stopPropagation(); (e.currentTarget.closest('tr') as HTMLElement | null)?.click(); }}>{p.name}</button>
    {p.aliases.length > 0 && <small>別名：{p.aliases.join('、')}</small>}</>},
  {id: 'kind', label: '種類', sortKey: 'kind', render: p => kindLabel(p)},
  {id: 'note', label: '請求・入金メモ', sortKey: 'note', className: 'live-note', render: p => p.billingNote || '未登録'},
  {id: 'count', label: '物件数', sortKey: 'count', render: p => `${p.propertyCount}件`},
  {id: 'updated', label: '最終更新', hidden: true, render: p => fmtDate(p.updatedAt)},
];

export function LiveParties({session, lookups, onAuthError, notify, onOpenProperty}: Common & {onOpenProperty: (code: string) => void}) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [sort, setSort] = useState('');
  const [page, setPage] = useState(1);
  const [prefs, setPrefs] = useTablePrefs('cbs-table-parties', partyColumns);
  const dq = useDebounced(q);
  useEffect(() => setPage(1), [dq, kind, sort, prefs.pageSize]);
  const params = {q: dq, kind, sort};
  const {data, error, loading, reload} = useList<PartyRow>(session, '/api/v1/parties' + query({...params, limit: prefs.pageSize, offset: (page - 1) * prefs.pageSize}), [session], onAuthError);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PartyDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<PartyForm>(toPartyForm(null));
  const [formError, setFormError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('基本情報');

  async function openParty(id: string) {
    setOpenId(id); setDetail(null); setEditing(false); setFormError(''); setConflict(false); setTab('基本情報');
    try {
      const d = await api<PartyDetail>(session, 'GET', `/api/v1/parties/${id}`);
      setDetail(d); setForm(toPartyForm(d));
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : '読み込みに失敗しました。');
    }
  }
  function startNew() {
    setOpenId(''); setDetail(null); setEditing(true); setFormError(''); setConflict(false); setForm(toPartyForm(null));
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) { setFormError('会社名を入力してください。'); return; }
    setSaving(true); setFormError(''); setConflict(false);
    const {aliasesText, ...rest} = form;
    const body = {...rest, aliases: aliasesText.split('\n').map(s => s.trim()).filter(Boolean), ...(detail ? {rowVersion: detail.rowVersion} : {})};
    try {
      const d = detail
        ? await api<PartyDetail>(session, 'PATCH', `/api/v1/parties/${detail.id}`, body)
        : await api<PartyDetail>(session, 'POST', '/api/v1/parties', body);
      setDetail(d); setOpenId(d.id); setForm(toPartyForm(d)); setEditing(false);
      notify(detail ? '保存しました' : '登録しました');
      reload();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onAuthError();
      if (err instanceof ApiError && err.status === 409) setConflict(true);
      setFormError(err instanceof ApiError ? err.message : '保存できませんでした。');
    } finally {
      setSaving(false);
    }
  }
  async function exportCsv() {
    try {
      await downloadCsv(session, '/api/v1/parties.csv' + query(params), '取引先一覧.csv');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'CSVを作成できませんでした。');
    }
  }
  const set = (k: keyof PartyForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm({...form, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value});

  return <>
    <div className="live-actions">
      {!isStaging && <button onClick={exportCsv}><Download size={18}/>CSV出力</button>}
      <button className="primary" onClick={startNew}><Plus size={18}/>取引先を登録</button>
    </div>
    <section className="card list-card">
      <div className="toolbar">
        <label className={`search text-${prefs.textSize}`}><Search size={20}/><input aria-label="取引先を検索" placeholder="会社名・別名で検索" value={q} onChange={e => setQ(e.target.value)}/></label>
        <select aria-label="種類で絞り込む" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="">顧客・業者すべて</option><option value="customer">顧客</option><option value="vendor">業者</option>
        </select>
        <span className="count">{loading ? '検索中…' : `${data?.total ?? 0}件`}</span>
        {data && <Pager page={page} pageSize={prefs.pageSize} total={data.total} onPage={setPage}/>}
        <PrefsButton columns={partyColumns} prefs={prefs} onChange={setPrefs}/>
      </div>
      {error && <p className="error" role="alert">{error} <button onClick={reload}><RefreshCw size={14}/>再読み込み</button></p>}
      <div className="table-wrap">
        {data && <DataTable columns={partyColumns} prefs={prefs} rows={data.items} sort={sort} onSort={setSort} onWidthsChange={widths => setPrefs(p => ({...p, widths}))} onOpen={p => openParty(p.id)}/>}
        {data && !data.items.length && <div className="empty"><Search size={28}/><h3>一致する取引先がありません</h3></div>}
      </div>
      {data && data.total > 0 && <div className="table-footer">
        <span>{(page - 1) * prefs.pageSize + 1}–{(page - 1) * prefs.pageSize + data.items.length} / {data.total}件</span>
        <Pager page={page} pageSize={prefs.pageSize} total={data.total} onPage={p => { setPage(p); window.scrollTo({top: 0}); }}/>
      </div>}
    </section>

    <Dialog open={openId !== null} onClose={() => setOpenId(null)}>
      <div className="dialog-header">
        <div><small>取引先</small><h2>{editing ? (detail ? '編集' : '新しい取引先を登録') : detail?.name ?? '読み込み中…'}</h2></div>
        <button className="icon-button" aria-label="閉じる" onClick={() => setOpenId(null)}><X/></button>
      </div>
      {detail && !editing && <div className="tabs">{['基本情報', '物件', '更新履歴'].map(t =>
        <button className={tab === t ? 'selected' : ''} key={t} onClick={() => setTab(t)}>{t}</button>)}</div>}
      <form noValidate onSubmit={save}>
        <div className="dialog-body">
          {formError && <p className="error" role="alert">{formError} {conflict && detail &&
            <button type="button" onClick={() => openParty(detail.id)}><RefreshCw size={14}/>最新の内容を読み込む</button>}</p>}
          {editing ? <div className="field-grid">
            <label className="wide"><span>会社名（必須）</span><input required value={form.name} onChange={set('name')}/></label>
            <label className="wide"><span>別名（略称・請求一覧での表記など。1行に1つ）</span><textarea rows={3} value={form.aliasesText} onChange={set('aliasesText')}/></label>
            <label className="live-check"><input type="checkbox" checked={form.isCustomer} onChange={set('isCustomer')}/><span>顧客</span></label>
            <label className="live-check"><input type="checkbox" checked={form.isVendor} onChange={set('isVendor')}/><span>業者</span></label>
            <label className="wide"><span>請求・入金メモ（請求書の送り方・入金の流れなど）</span><textarea rows={4} value={form.billingNote} onChange={set('billingNote')}/></label>
          </div> : !detail ? <p className="muted">読み込み中…</p> : tab === '基本情報' ? <div className="field-grid">
            {[['会社名', detail.name], ['種類', kindLabel(detail)], ['別名', detail.aliases.join('、')], ['請求・入金メモ', detail.billingNote]].map(([k, v]) =>
              <label key={k} className={k === '種類' ? '' : 'wide'}><span>{k}</span><div className="field-value live-note-full">{v || '未登録'}</div></label>)}
          </div> : tab === '物件' ? <div>
            {detail.properties.length ? detail.properties.map(p =>
              <button type="button" className="related" key={p.id} onClick={() => { setOpenId(null); onOpenProperty(p.propertyCode); }}>
                <Building2 size={18}/><span><strong>{p.name}</strong><small>{p.propertyCode}</small></span><ChevronRight size={16}/></button>)
              : <p className="muted">物件なし</p>}
          </div> : <History items={detail.history} lookups={lookups}/>}
        </div>
        <div className="dialog-footer">
          <span>{session.personName}</span>
          {editing ? <>
            <button type="button" onClick={() => { if (detail) { setForm(toPartyForm(detail)); setEditing(false); setFormError(''); } else setOpenId(null); }}>キャンセル</button>
            <button className="primary" type="submit" disabled={saving}>{saving ? '保存しています…' : '保存する'}</button>
          </> : detail && <button type="button" className="primary" onClick={() => { setTab('基本情報'); setEditing(true); }}>編集する</button>}
        </div>
      </form>
    </Dialog>
  </>;
}
