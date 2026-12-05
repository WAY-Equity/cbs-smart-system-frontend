// Client for the CBS Smart System API (WAY-Equity/cbs-smart-system-backend).
// The API is used only when VITE_API_URL is set at build time; otherwise the
// app stays the localStorage demo.

export const API_URL: string = (import.meta as any).env?.VITE_API_URL?.replace(/\/$/, '') ?? '';
export const apiEnabled = API_URL !== '';

// auth is the whole Authorization header value: `Bearer <Auth0 ID token>`
// (session.ts). personName is the login's email, shown on save buttons.
export type Session = {auth: string; personName: string};

export class ApiError extends Error {
  status: number;
  field: string;
  constructor(status: number, message: string, field = '') {
    super(message);
    this.status = status;
    this.field = field;
  }
}

function headers(s: Session | null, json = false): HeadersInit {
  const h: Record<string, string> = {};
  if (s?.auth) h.Authorization = s.auth;
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

async function request(s: Session | null, method: string, path: string, body?: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: headers(s, body !== undefined),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'サーバーに接続できません。');
  }
  if (!res.ok) {
    let msg = '読み込みに失敗しました。';
    let field = '';
    try {
      const j = await res.json();
      msg = j.error || msg;
      field = j.field || '';
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, msg, field);
  }
  return res;
}

export async function api<T>(s: Session | null, method: string, path: string, body?: unknown): Promise<T> {
  const res = await request(s, method, path, body);
  return (await res.json()) as T;
}

/** Downloads a CSV from the API (the auth header rules out a plain link). */
export async function downloadCsv(s: Session | null, path: string, fallbackName: string) {
  const res = await request(s, 'GET', path);
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)/.exec(cd);
  const name = m ? decodeURIComponent(m[1]) : fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function query(params: Record<string, string | number | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

// --- shapes returned by the API (see backend docs/API.md) -------------------

export type Option = {id: string; name: string; group?: string};
export type Lookups = {
  branches: Option[]; departments: Option[]; people: Option[]; customers: Option[]; propertyStatuses: Record<string, string>;
};
export type Change = {before: unknown; after: unknown};
export type HistoryEntry = {at: string; actorName: string; action: string; diff: Record<string, Change>};
export type Page<T> = {items: T[]; total: number};

export type PropertyRow = {
  id: string; propertyCode: string; name: string;
  customerId: string | null; customerName: string;
  departmentId: string | null; departmentName: string; branchName: string;
  ownerId: string | null; ownerName: string;
  status: string; address: string | null; aliases: string[]; updatedAt: string; rowVersion: number;
};
export type LedgerLine = {item: string; workMonth?: string; billMonth?: string; vendor?: string; amounts: Record<string, number>; notes?: Record<string, string>; total: number};
export type Ledger = {
  id: string; name: string; kind: string; address: string; latitude: number | null; longitude: number | null; access: string;
  services: string[]; floorArea: string; buildingAct: string; notes: string; startDate: string | null; changedOn: string | null;
  customerName: string; customerContact: string; customerAddress: string; customerTel: string; customerFax: string;
  feeCleaningYear: number | null; feeFacilityYear: number | null; costCleaningYear: number | null; costFacilityYear: number | null;
  staff: {work: string; name: string; days: string; hours: string; phone: string}[];
  reports: {item: string; due: string; method: string}[];
  schedule: {group: string; item: string; months: number[]; vendor: string; monthlyFee: string; note: string}[];
  income: LedgerLine[]; costs: LedgerLine[]; sheetUpdatedOn: string | null;
  sourceFile: string; sourceSheet: string; updatedAt: string; rowVersion: number; properties: {id: string; propertyCode: string; name: string}[];
};
export type BillingLine = {
  rowNo: number; service: string; itemCode: string; workMonth: string; billMonth: string;
  months: string[]; amounts: Record<string, number>; total: number | null; start: string; cancel: string; fileName: string;
};
export type PropertyDetail = PropertyRow & {history: HistoryEntry[]; billing?: BillingLine[]; ledger?: Ledger | null};

export type PartyRow = {
  id: string; name: string; isCustomer: boolean; isVendor: boolean; billingNote: string;
  aliases: string[]; propertyCount: number; updatedAt: string; rowVersion: number;
};
export type PartyDetail = PartyRow & {properties: {id: string; propertyCode: string; name: string}[]; history: HistoryEntry[]};

// --- X2 売上・請求 (read-only) ---------------------------------------------

export type ReconStatus = 'match' | 'unbilled' | 'unplanned' | 'diff';
export type BillingMonth = {month: string; final: boolean; invoices: number; lines: number; amount: number};
export type LineMonth = {month: string; planned: number | null; note?: string; billed: number | null; status?: ReconStatus};
export type ContractLine = {
  id: string; periodNo: number; itemCode: string | null; serviceName: string; monthlyBilling: boolean;
  workMonths: string | null; billingRule: string | null; closingDay: string | null; billingDay: string | null;
  ledgerMark: string; codeDepartment: string | null; workDepartment: string | null; isTs: boolean;
  startsOn: string | null; cancelledOn: string | null; sharedCode: boolean; months: LineMonth[];
};
export type InvoiceLine = {
  invoiceNo: string; bookedOn: string; final: boolean; itemName: string; itemCode: string | null;
  amount: number; detail: string | null; contractLineId: string | null;
};
export type PropertyBilling = {months: BillingMonth[]; lines: ContractLine[]; invoices: InvoiceLine[]};
export type ReconRow = {
  status: ReconStatus; contractLineId: string | null; propertyId: string | null; propertyCode: string | null; propertyName: string | null;
  customerName: string | null; itemCode: string | null; name: string; kind: string; department: string | null;
  planned: number | null; billed: number | null; diff: number; planNote?: string; invoiceNos: string[];
};
export type Reconciliation = {month: string; final: boolean; counts: Partial<Record<ReconStatus, number>>; items: ReconRow[]; total: number};
export type SalesInvoice = {
  id: string; invoiceNo: string; customerId: string | null; customerName: string; subject: string | null;
  invoiceDate: string; bookedOn: string; tags: string[]; subtotal: number; tax: number; total: number;
  final: boolean; lines: number; unlinked: number;
};
