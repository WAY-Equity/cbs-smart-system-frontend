// The property page's tabs built on the 物件台帳 (ledger) and the billing list.
import type {ReactNode} from 'react';
import type {Ledger, LedgerLine, BillingLine, PropertyDetail, Session} from './api';
import {PropertyBillingSections} from './Billing';

const FISCAL = [10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9]; // CBS's year starts in October
const yen = (n: number | null | undefined) => n == null ? '' : n.toLocaleString('ja-JP');
const day = (s: string | null | undefined) => s ? new Date(s).toLocaleDateString('ja-JP', {timeZone: 'UTC'}) : '';
const blank = <span className="muted">未登録</span>;

function Fields({items}: {items: [string, ReactNode, boolean?][]}) {
  return <div className="field-grid">{items.map(([k, v, wide]) =>
    <label key={k} className={wide ? 'wide' : ''}><span>{k}</span><div className="field-value">{v || blank}</div></label>)}</div>;
}

function Section({title, children}: {title: string; children: ReactNode}) {
  return <section className="ledger-section"><h3>{title}</h3>{children}</section>;
}

function NoLedger() {
  return <p className="muted">物件台帳 未登録</p>;
}

export function MapEmbed({address}: {address: string}) {
  const q = encodeURIComponent(address);
  return <div className="ledger-map">
    <iframe title="地図" loading="lazy" referrerPolicy="no-referrer" src={`https://maps.google.com/maps?q=${q}&output=embed`}/>
    <a href={`https://www.google.com/maps/search/?api=1&query=${q}`} target="_blank" rel="noreferrer">Google マップで開く</a>
  </div>;
}

/** 基本情報 below the property's own fields: 物件概要, 顧客情報, 常駐者. */
export function LedgerOverview({l}: {l: Ledger | null}) {
  if (!l) return <Section title="物件台帳"><NoLedger/></Section>;
  // Made in the app only to hold 特記事項 (no 物件台帳 file yet).
  if (!l.sourceFile) return <>
    <Section title="特記事項"><Fields items={[['特記事項', l.notes, true]]}/></Section>
    <Section title="物件台帳"><NoLedger/></Section>
  </>;
  return <>
    <Section title="物件概要">
      <Fields items={[
        ['物件名（台帳）', l.name, true], ['所在地', l.address, true], ['交通', l.access], ['種別', l.kind],
        ['請負業務', l.services.join('・')], ['延床面積', l.floorArea && `${l.floorArea} ㎡`], ['ビル管法', l.buildingAct],
        ['開始年月日', day(l.startDate)], ['変更年月日', day(l.changedOn)], ['特記事項', l.notes, true],
      ]}/>
    </Section>
    <Section title="顧客情報">
      <Fields items={[['顧客名', l.customerName, true], ['担当者', l.customerContact], ['住所', l.customerAddress],
        ['TEL', l.customerTel], ['FAX', l.customerFax]]}/>
    </Section>
    <Section title="常駐者">
      {l.staff.length ? <div className="table-wrap"><table className="ledger-table">
        <thead><tr><th>作業内容</th><th>氏名</th><th>曜日</th><th>時間</th><th>連絡先</th></tr></thead>
        <tbody>{l.staff.map((s, i) => <tr key={i}><td>{s.work}</td><td>{s.name}</td><td>{s.days}</td><td>{s.hours}</td><td>{s.phone}</td></tr>)}</tbody>
      </table></div> : blank}
      {l.reports.length > 0 && <div className="table-wrap"><table className="ledger-table">
        <thead><tr><th>報告事項</th><th>期日</th><th>方法</th></tr></thead>
        <tbody>{l.reports.map((r, i) => <tr key={i}><td>{r.item}</td><td>{r.due}</td><td>{r.method}</td></tr>)}</tbody>
      </table></div>}
    </Section>
    <p className="ledger-source">物件台帳 {l.sourceSheet}{l.sheetUpdatedOn ? `（更新日 ${day(l.sheetUpdatedOn)}）` : ''}{l.properties.length > 1 ? ` ・ 同じ台帳の物件: ${l.properties.map(p => p.propertyCode).join('、')}` : ''}</p>
  </>;
}

export function ManagementSchedule({l}: {l: Ledger | null}) {
  if (!l?.sourceFile) return <Section title="管理スケジュール"><NoLedger/></Section>;
  return <Section title="管理スケジュール">
    {l.schedule.length ? <div className="table-wrap"><table className="ledger-table schedule">
      <thead><tr><th>項目</th>{FISCAL.map(m => <th key={m}>{m}月</th>)}<th>実施者</th></tr></thead>
      <tbody>{l.schedule.map((s, i) => <tr key={i}>
        <td>{s.group && <small>{s.group}</small>}{s.item.trim()}</td>
        {FISCAL.map(m => <td key={m} className="mark">{s.months.includes(m) ? '○' : ''}</td>)}
        <td>{s.vendor || '自社'}</td>
      </tr>)}</tbody>
    </table></div> : blank}
  </Section>;
}

function MonthTable({lines, extra}: {lines: LedgerLine[]; extra: [string, (l: LedgerLine) => string][]}) {
  const sum = (m: number) => lines.reduce((t, l) => t + (l.amounts[String(m)] ?? 0), 0);
  return <div className="table-wrap"><table className="ledger-table money">
    <thead><tr><th>業務項目</th>{extra.map(([h]) => <th key={h}>{h}</th>)}{FISCAL.map(m => <th key={m}>{m}月</th>)}<th>合計</th></tr></thead>
    <tbody>{lines.map((l, i) => <tr key={i}><td>{l.item}</td>{extra.map(([h, f]) => <td key={h}>{f(l)}</td>)}
      {FISCAL.map(m => <td key={m}>{l.amounts[String(m)] != null ? yen(l.amounts[String(m)]) : l.notes?.[String(m)] ?? ''}</td>)}<td>{yen(l.total)}</td></tr>)}</tbody>
    <tfoot><tr><td>月合計</td>{extra.map(([h]) => <td key={h}/>)}{FISCAL.map(m => <td key={m}>{yen(sum(m))}</td>)}
      <td>{yen(lines.reduce((t, l) => t + l.total, 0))}</td></tr></tfoot>
  </table></div>;
}

function BillingTable({lines}: {lines: BillingLine[]}) {
  if (!lines.length) return blank;
  const months = lines.find(l => l.months.length)?.months ?? [];
  return <div className="table-wrap"><table className="ledger-table money">
    <thead><tr><th>業務項目</th><th>品目コード</th><th>実施月</th><th>請求月</th>{months.map(m => <th key={m}>{m}</th>)}<th>合計</th><th>契約開始</th><th>解約</th></tr></thead>
    <tbody>{lines.map(l => <tr key={l.rowNo}><td>{l.service}</td><td>{l.itemCode}</td><td>{l.workMonth}</td><td>{l.billMonth}</td>
      {months.map(m => <td key={m}>{yen(l.amounts[m])}</td>)}<td>{yen(l.total)}</td><td>{l.start}</td><td>{l.cancel}</td></tr>)}</tbody>
  </table></div>;
}

/** 契約・請求: the ledger's contract amounts, and the billing-list lines with
 * what MF billed (the raw billing-list rows when no contract lines exist yet). */
export function ContractBilling({d, session}: {d: PropertyDetail; session?: Session}) {
  const l = d.ledger;
  return <>
    <Section title="受託金額（年額）">
      {l ? <Fields items={[['清掃管理', yen(l.feeCleaningYear)], ['設備管理', yen(l.feeFacilityYear)],
        ['合計', yen((l.feeCleaningYear ?? 0) + (l.feeFacilityYear ?? 0))]]}/> : <NoLedger/>}
    </Section>
    <Section title="契約（収支）">{l?.income.length ? <MonthTable lines={l.income} extra={[['実施月', x => x.workMonth ?? ''], ['請求月', x => x.billMonth ?? '']]}/> : l ? blank : <NoLedger/>}</Section>
    {session ? <PropertyBillingSections session={session} propertyId={d.id} fallback={d.billing ?? []}/>
      : <Section title="請求一覧"><BillingTable lines={d.billing ?? []}/></Section>}
  </>;
}

/** 支払・業者: cost lines, vendors from the schedule, and the margin. */
export function CostsVendors({d}: {d: PropertyDetail}) {
  const l = d.ledger;
  if (!l) return <Section title="支払・業者"><NoLedger/></Section>;
  const income = l.income.reduce((t, x) => t + x.total, 0);
  const cost = l.costs.reduce((t, x) => t + x.total, 0);
  const vendors = [...new Set([...l.costs.map(c => c.vendor ?? ''), ...l.schedule.map(s => s.vendor)].filter(Boolean))];
  return <>
    <Section title="粗利（年額）">
      <Fields items={[['契約金額', yen(income)], ['原価', yen(cost)], ['粗利', yen(income - cost)],
        ['利率', income ? `${((income - cost) / income * 100).toFixed(1)}%` : '']]}/>
    </Section>
    <Section title="委託金額（年額）">
      <Fields items={[['清掃管理', yen(l.costCleaningYear)], ['設備管理', yen(l.costFacilityYear)],
        ['合計', yen((l.costCleaningYear ?? 0) + (l.costFacilityYear ?? 0))]]}/>
    </Section>
    <Section title="原価（収支）">{l.costs.length ? <MonthTable lines={l.costs} extra={[['実施業者', x => x.vendor ?? '']]}/> : blank}</Section>
    <Section title="業者・委託業務">
      {l.schedule.some(s => s.vendor || s.monthlyFee) ? <div className="table-wrap"><table className="ledger-table">
        <thead><tr><th>実施者</th><th>項目</th><th>委託金額（月額）</th><th>備考</th></tr></thead>
        <tbody>{l.schedule.filter(s => s.vendor || s.monthlyFee).map((s, i) =>
          <tr key={i}><td>{s.vendor}</td><td>{s.group && <small>{s.group}</small>}{s.item.trim()}</td>
            <td className="pre">{/^\d+$/.test(s.monthlyFee) ? yen(Number(s.monthlyFee)) : s.monthlyFee}</td><td>{s.note}</td></tr>)}</tbody>
      </table></div> : blank}
      {vendors.length > 0 && <p className="muted">業者：{vendors.join('、')}</p>}
    </Section>
  </>;
}

/** 見積・発注: no data source imported yet. */
export function QuotesOrders() {
  return <>
    <Section title="見積">
      <div className="table-wrap"><table className="ledger-table"><thead><tr><th>見積番号</th><th>日付</th><th>件名</th><th>金額</th><th>状態</th></tr></thead>
        <tbody><tr><td colSpan={5} className="muted">未登録</td></tr></tbody></table></div>
    </Section>
    <Section title="発注">
      <div className="table-wrap"><table className="ledger-table"><thead><tr><th>発注日</th><th>業者</th><th>作業内容</th><th>金額</th><th>完了</th></tr></thead>
        <tbody><tr><td colSpan={5} className="muted">未登録</td></tr></tbody></table></div>
    </Section>
  </>;
}
