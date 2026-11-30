/**
 * profile-service medical records (profile.openapi.yaml: records, record-grants, record-access-log).
 * Files are encrypted at rest server-side; the app never stores them.
 */
export const RECORD_TYPES = ['lab_result', 'imaging_report', 'prescription', 'referral_letter', 'discharge_summary', 'other'] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

export const GRANT_PURPOSES = ['consultation', 'treatment', 'second_opinion', 'follow_up', 'other'] as const;
export type GrantPurpose = (typeof GRANT_PURPOSES)[number];

/** Same choices as the web share dialog. */
export const EXPIRY_CHOICES = [7, 30, 90, 180] as const;
export const DEFAULT_EXPIRY_DAYS = 30;

export const RECORD_CONTENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type RecordContentType = (typeof RECORD_CONTENT_TYPES)[number];
/** Client-side limit; profile-service enforces its own (usage.max_file_bytes). */
export const MAX_RECORD_BYTES = 10 * 1024 * 1024;

export type GranteeType = 'provider' | 'facility';
export type GrantStatus = 'active' | 'expired' | 'revoked';

export interface RecordShare {
  grant_id: string;
  grantee_type: GranteeType;
  grantee_id: string;
  grantee_name: string;
  purpose: GrantPurpose;
  expires_at: string;
}

export interface MedicalRecord {
  id: string;
  user_id: string;
  title: string;
  type: RecordType;
  document_date: string | null;
  note: string | null;
  file_name: string;
  content_type: RecordContentType;
  size_bytes: number;
  created_at: string;
  updated_at: string;
  shares: RecordShare[];
}

export interface RecordUsage {
  record_count: number;
  total_bytes: number;
  max_records: number;
  max_total_bytes: number;
  max_file_bytes: number;
}

export interface RecordList {
  data: MedicalRecord[];
  usage: RecordUsage;
}

/** A local file chosen with the camera, photo library or document picker. */
export interface RecordFile {
  uri: string;
  name: string;
  type: RecordContentType;
  size: number;
}

export interface RecordUploadInput {
  file: RecordFile;
  title: string;
  type: RecordType;
  document_date?: string;
  note?: string;
}

export interface RecordGrantCreate {
  grantee_type: GranteeType;
  grantee_id: string;
  record_ids: string[];
  purpose: GrantPurpose;
  expires_in_days?: number;
  appointment_id?: string;
}

export interface RecordGrant {
  id: string;
  user_id: string;
  grantee_type: GranteeType;
  grantee_id: string;
  grantee_name: string;
  record_ids: string[];
  purpose: GrantPurpose;
  appointment_id: string | null;
  status: GrantStatus;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
}

export interface RecordAccessLogEntry {
  id: string;
  record_id: string;
  grant_id: string | null;
  action: 'view' | 'download' | 'grant' | 'revoke' | 'delete' | 'denied';
  attempted: 'view' | 'download' | null;
  reason: string | null;
  actor: { kind: 'owner' | 'practitioner' | 'facility_staff' | 'other'; user_id: string | null };
  organisation: { type: GranteeType; id: string; name: string | null } | null;
  client: { network: string | null; agent: string | null };
  occurred_at: string;
}

export type FileCheck = { ok: true } | { ok: false; reason: 'type' | 'size' | 'empty' };

/** Checks a picked file before upload (the server re-checks the real type from the bytes). */
export function checkRecordFile(file: Pick<RecordFile, 'type' | 'size'>, maxBytes = MAX_RECORD_BYTES): FileCheck {
  if (!(RECORD_CONTENT_TYPES as readonly string[]).includes(file.type)) return { ok: false, reason: 'type' };
  if (!file.size) return { ok: false, reason: 'empty' };
  if (file.size > maxBytes) return { ok: false, reason: 'size' };
  return { ok: true };
}

/** Maps a picker's mime type / file name to an accepted content type, or null. */
export function contentTypeOf(mime: string | null | undefined, name: string | null | undefined): RecordContentType | null {
  const m = (mime ?? '').toLowerCase();
  if (m === 'application/pdf') return 'application/pdf';
  if (m === 'image/jpeg' || m === 'image/jpg') return 'image/jpeg';
  if (m === 'image/png') return 'image/png';
  const ext = (name ?? '').toLowerCase().split('.').pop();
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  return null;
}

/** Byte size kept left-to-right inside Arabic/Persian sentences (Unicode LTR isolate, as on the web). */
export function formatBytes(bytes: number, locale: string): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `\u2066${new Intl.NumberFormat(locale, { maximumFractionDigits: unit ? 1 : 0 }).format(value)} ${units[unit]}\u2069`;
}
