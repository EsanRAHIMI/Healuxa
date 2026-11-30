/**
 * Creates a synthetic customer with a booking, a medical record shared with the practitioner and a
 * concierge request, against the local stack (scripts/local-stack.sh, after e2e/seed.mjs). Used for
 * simulator walkthroughs and screenshots. The generated password is written only to the git-ignored
 * e2e/.stack/customer.json.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';

const ID = process.env.E2E_IDENTITY_URL ?? 'http://127.0.0.1:8701';
const PV = process.env.E2E_PROVIDER_URL ?? 'http://127.0.0.1:8705';
const AP = process.env.E2E_APPOINTMENT_URL ?? 'http://127.0.0.1:8707';
const CO = process.env.E2E_CONCIERGE_URL ?? 'http://127.0.0.1:8721';
const PF = process.env.E2E_PROFILE_URL ?? 'http://127.0.0.1:8702';

async function call(base, method, path, { token, body, form, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : undefined;
}

const email = `customer+${Date.now()}@example.com`;
const password = `Loc-${randomBytes(9).toString('base64url')}-1a`;
const reg = await call(ID, 'POST', '/v1/auth/register', {
  body: { identifier: email, password, locale: 'en' },
  headers: { 'Idempotency-Key': randomUUID() },
});
const token = reg.access_token;

const services = await call(PV, 'GET', '/v1/services?limit=10');
const svc = services.data[0];
const from = new Date(Date.now() + 2 * 86400e3).toISOString().slice(0, 10);
const to = new Date(Date.now() + 9 * 86400e3).toISOString().slice(0, 10);
const slots = await call(AP, 'GET', `/v1/services/${svc.id}/slots?from=${from}&to=${to}`);
const slot = (slots.data ?? slots.slots ?? [])[0];
const appt = await call(AP, 'POST', '/v1/appointments', {
  token,
  body: { service_id: svc.id, scheduled_at: slot.start ?? slot.starts_at ?? slot.scheduled_at, channel: 'app' },
  headers: { 'Idempotency-Key': randomUUID() },
});
await call(AP, 'POST', `/v1/appointments/${appt.id}/status`, {
  token,
  body: { transition: 'submit' },
  headers: { 'Idempotency-Key': randomUUID() },
}).catch((e) => console.warn(String(e)));

const pdf = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n' + 'Synthetic test document. '.repeat(40) + '\n%%EOF\n');
const form = new FormData();
form.append('file', new Blob([pdf], { type: 'application/pdf' }), 'blood-panel.pdf');
form.append('title', 'Blood panel (sample)');
form.append('type', 'lab_result');
form.append('document_date', new Date().toISOString().slice(0, 10));
const record = await call(PF, 'POST', '/v1/records', { token, form, headers: { 'Idempotency-Key': randomUUID() } });
await call(PF, 'POST', '/v1/record-grants', {
  token,
  body: { grantee_type: 'provider', grantee_id: svc.provider_id, record_ids: [record.id], purpose: 'consultation', expires_in_days: 30, appointment_id: appt.id },
  headers: { 'Idempotency-Key': randomUUID() },
});
await call(CO, 'POST', '/v1/concierge/cases', {
  token,
  body: { category: 'specialist_search', languages: ['en'], needs_note: 'Synthetic test request.' },
  headers: { 'Idempotency-Key': randomUUID() },
}).catch((e) => console.warn(String(e)));

mkdirSync(new URL('./.stack/', import.meta.url), { recursive: true });
writeFileSync(new URL('./.stack/customer.json', import.meta.url), JSON.stringify({ email, password }, null, 2));
console.log(`customer ready: appointment ${appt.id}, record ${record.id} (credentials in e2e/.stack/customer.json)`);
