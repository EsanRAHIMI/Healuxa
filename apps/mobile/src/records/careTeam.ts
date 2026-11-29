import type { ApiClient } from '../api/client';
import type { Appointment } from '../api/types';
import type { GranteeType } from '../api/recordsTypes';

export interface Grantee {
  type: GranteeType;
  id: string;
  name: string;
  /** most recent booking with this organisation (sent as the grant's appointment_id) */
  appointmentId?: string;
}

const IGNORED = new Set(['held', 'expired', 'declined']);

/**
 * Practitioners and clinics from the customer's own bookings, named from the public directory —
 * the same list the web share dialog offers ("From your bookings").
 */
export async function loadCareTeam(api: ApiClient, token: string): Promise<Grantee[]> {
  const page = await api.appointments.list(token, { sort: '-scheduled_at' });
  const relevant = page.data.filter((a: Appointment) => !IGNORED.has(a.status));
  const providers = new Map<string, string>();
  const facilities = new Map<string, string>();
  for (const a of relevant) {
    if (!providers.has(a.provider_id)) providers.set(a.provider_id, a.id);
    if (!facilities.has(a.facility_id)) facilities.set(a.facility_id, a.id);
  }
  const [ps, fs] = await Promise.all([
    Promise.all([...providers].map(async ([id, appt]) => {
      const r = await api.directory.getProvider(id).catch(() => null);
      return r ? ({ type: 'provider', id, name: r.data.display_name, appointmentId: appt } as Grantee) : null;
    })),
    Promise.all([...facilities].map(async ([id, appt]) => {
      const r = await api.directory.getFacility(id).catch(() => null);
      return r ? ({ type: 'facility', id, name: r.data.name, appointmentId: appt } as Grantee) : null;
    })),
  ]);
  return [...ps, ...fs].filter((g): g is Grantee => g !== null);
}
