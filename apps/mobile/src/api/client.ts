/**
 * The app's API adapter. Screens depend on this interface only, so the transport and wire types
 * can be replaced by the shared `@healuxa/api-client` package without touching UI code.
 *
 * Operation ids refer to packages/api-contracts/openapi/*.yaml.
 */
import type { PublicCache } from '../cache/publicCache';
import { parseSseChunk, type StreamHandlers } from '../assistant/sse';
import type { AssistantSession, AssistantTurn } from './assistantTypes';
import { ApiError, parseErrorBody } from './errors';
import type {
  MedicalRecord,
  RecordAccessLogEntry,
  RecordGrant,
  RecordGrantCreate,
  RecordList,
  RecordUploadInput,
} from './recordsTypes';
import { buildUrl, type FetchLike, type Query, request } from './http';
import type {
  Account,
  UsernameCheck,
  AccountUpdate,
  Appointment,
  Assessment,
  AssessmentResponse,
  Branch,
  CaseCreate,
  CaseMessage,
  ConciergeCase,
  CustomerTransition,
  DeviceToken,
  InboxNotification,
  Journey,
  JourneyCreate,
  Milestone,
  NextAction,
  NotificationPreferences,
  NotificationPreferencesUpdate,
  ProviderOption,
  SlotList,
  StatusTransition,
  Facility,
  LoginRequest,
  OperatingHours,
  Page,
  ClaimPreview,
  ClaimResult,
  Provider,
  ProviderSearch,
  RegisterRequest,
  Referral,
  Roadmap,
  ServiceOffering,
  ServiceSearch,
  Session,
  TokenResponse,
} from './types';

export interface PublicResult<T> {
  data: T;
  /** true when the network failed and cached public content is shown instead */
  fromCache: boolean;
  storedAt?: number;
}

export interface IdentityApi {
  /** identity: authRegister */
  register(body: RegisterRequest, idempotencyKey: string): Promise<TokenResponse>;
  /** identity: authLogin */
  login(body: LoginRequest): Promise<TokenResponse>;
  /** identity: authRefresh (rotates the refresh token) */
  refresh(refreshToken: string): Promise<TokenResponse>;
  /** identity: authLogout */
  logout(accessToken: string): Promise<void>;
  /** identity: listSessions */
  listSessions(accessToken: string, cursor?: string): Promise<Page<Session>>;
  /** identity: authDeleteAccount — permanent; requires the password again */
  deleteAccount(accessToken: string, password: string): Promise<void>;
  /** identity: revokeSession */
  revokeSession(accessToken: string, sessionId: string): Promise<void>;
  /** identity: authGetMe — the account holder's own details */
  getMe(accessToken: string): Promise<Account>;
  /** identity: authEmailVerification — e-mails a verification link to the account's own address */
  requestEmailVerification(accessToken: string, locale?: 'en' | 'ar' | 'fa'): Promise<{ status: 'sent' | 'already_verified' | 'not_email' }>;
  /** identity: authUpdateMe */
  updateMe(accessToken: string, body: AccountUpdate): Promise<Account>;
  /** identity: authUsernameCheck */
  checkUsername(accessToken: string, username: string): Promise<UsernameCheck>;
  /** identity: authPutAvatar — the image file (JPEG, PNG or WebP, at most 2 MB) as the raw body */
  uploadAvatar(accessToken: string, file: { uri: string; type: string }): Promise<Account>;
  /** identity: authDeleteAvatar */
  removeAvatar(accessToken: string): Promise<Account>;
  /** identity: getAvatar — public image URL for an avatar key */
  avatarUrl(key: string): string;
}

export interface DirectoryApi {
  /** provider: searchProviders */
  searchProviders(q: ProviderSearch): Promise<PublicResult<Page<Provider>>>;
  /** provider: getProvider */
  getProvider(id: string): Promise<PublicResult<Provider>>;
  /** provider: searchFacilities */
  searchFacilities(q: { city?: string; limit?: number; cursor?: string }): Promise<PublicResult<Page<Facility>>>;
  /** provider: getFacility */
  getFacility(id: string): Promise<PublicResult<Facility>>;
  /** provider: listBranches */
  listBranches(facilityId: string): Promise<PublicResult<{ data: Branch[] }>>;
  /** provider: getOperatingHours */
  getOperatingHours(branchId: string): Promise<PublicResult<OperatingHours>>;
  /** provider: listServices */
  listServices(q: ServiceSearch): Promise<PublicResult<Page<ServiceOffering>>>;
  /** provider: getServiceOffering */
  getService(id: string): Promise<PublicResult<ServiceOffering>>;
}

/**
 * appointment-service. Slots are public (never cached: they change by the minute); every other
 * call is the signed-in customer's own data and goes through SessionManager.withAuth.
 */
export interface AppointmentsApi {
  /** appointment: listAvailableSlots (from/to = branch-local dates, max 31 days) */
  listSlots(serviceId: string, from: string, to: string): Promise<SlotList>;
  /** appointment: listAppointments (own appointments when no scope filter is sent) */
  list(token: string, q?: { cursor?: string; from?: string; sort?: 'scheduled_at' | '-scheduled_at' }): Promise<Page<Appointment>>;
  /** appointment: getAppointment */
  get(token: string, id: string): Promise<Appointment>;
  /**
   * appointment: createAppointment — places a short hold (status `held`). `milestone_id` links the
   * booking to a journey step, which then follows the appointment's lifecycle.
   */
  hold(token: string, body: { service_id: string; scheduled_at: string; milestone_id?: string }, idempotencyKey: string): Promise<Appointment>;
  /** appointment: transitionAppointment — customer transitions only (submit, cancel) */
  transition(token: string, id: string, transition: CustomerTransition, idempotencyKey: string, reasonCode?: 'customer_request'): Promise<Appointment>;
  /** appointment: rescheduleAppointment — returns the NEW linked appointment */
  reschedule(token: string, id: string, scheduledAt: string, idempotencyKey: string): Promise<Appointment>;
  /** appointment: listAppointmentTransitions */
  transitions(token: string, id: string): Promise<{ data: StatusTransition[] }>;
}

/** concierge-service: the customer's own cases, provider options and secure messages. */
export interface ConciergeApi {
  /** concierge: createConciergeCase */
  create(token: string, body: CaseCreate, idempotencyKey: string): Promise<ConciergeCase>;
  /** concierge: listMyConciergeCases */
  listMine(token: string, cursor?: string): Promise<Page<ConciergeCase>>;
  /** concierge: getConciergeCase */
  get(token: string, id: string): Promise<ConciergeCase>;
  /** concierge: transitionConciergeCase (customers may cancel) */
  cancel(token: string, id: string): Promise<ConciergeCase>;
  /** concierge: listConciergeCaseOptions */
  options(token: string, id: string): Promise<{ data: ProviderOption[] }>;
  /** concierge: selectConciergeCaseOption */
  selectOption(token: string, id: string, optionId: string): Promise<ProviderOption>;
  /** concierge: listConciergeCaseMessages (oldest first) */
  messages(token: string, id: string, cursor?: string): Promise<Page<CaseMessage>>;
  /** concierge: postConciergeCaseMessage */
  postMessage(token: string, id: string, body: string): Promise<CaseMessage>;
  /** concierge: markConciergeCaseMessagesRead */
  markRead(token: string, id: string): Promise<void>;
}

/** notification-service: in-app inbox, channel preferences and push device tokens. */
export interface NotificationsApi {
  /** notification: listNotifications */
  inbox(token: string, q?: { unread_only?: boolean; cursor?: string }): Promise<Page<InboxNotification>>;
  /** notification: getUnreadNotificationCount */
  unreadCount(token: string): Promise<{ unread: number }>;
  /** notification: markNotificationRead */
  markRead(token: string, id: string): Promise<InboxNotification>;
  /** notification: markAllNotificationsRead */
  markAllRead(token: string): Promise<{ marked: number }>;
  /** notification: getPreferences (own user id only) */
  preferences(token: string, userId: string): Promise<NotificationPreferences>;
  /** notification: updatePreferences (omitted fields keep their value) */
  updatePreferences(token: string, userId: string, body: NotificationPreferencesUpdate): Promise<NotificationPreferences>;
  /** notification: registerDeviceToken (re-registering the same token is idempotent server-side) */
  registerDevice(token: string, platform: 'ios' | 'android', deviceToken: string): Promise<DeviceToken>;
  /** notification: deleteDeviceToken */
  deleteDevice(token: string, id: string): Promise<void>;
}

/**
 * transformation-engine: the customer's goal-driven coordination plan (phases and steps). It holds
 * no clinical data. Always the signed-in customer's own journey, never cached.
 */
export interface JourneysApi {
  /** transformation: createJourney (409 when the customer already has an active journey) */
  create(token: string, body: JourneyCreate, idempotencyKey: string): Promise<Journey>;
  /** transformation: getJourneyByUser — resolves null when there is no active journey (404) */
  getActive(token: string, userId: string): Promise<Journey | null>;
  /** transformation: getRoadmap */
  roadmap(token: string, journeyId: string): Promise<Roadmap>;
  /** transformation: getNextActions (pending steps of the current phase, most important first) */
  nextActions(token: string, journeyId: string): Promise<NextAction[]>;
  /** transformation: completeMilestone (409 when the step is already completed) */
  completeMilestone(token: string, journeyId: string, milestoneId: string, idempotencyKey: string): Promise<Milestone>;
  /** transformation: closeJourney — ends the journey so a new one can be started (idempotent) */
  close(token: string, journeyId: string): Promise<Journey>;
  /** transformation: listReferrals (view=customer) — the customer's referrals for one journey */
  referrals(token: string, journeyId: string): Promise<{ data: Referral[] }>;
  /** transformation: decideReferralAsCustomer — accept or decline (409 when already answered) */
  decideReferral(token: string, referralId: string, decision: 'accept' | 'decline', idempotencyKey: string): Promise<Referral>;
}

/** assessment-service: only the non-clinical `intake` preferences form is used by the app. */
export interface AssessmentsApi {
  /** assessment: startAssessment (kind `intake`) */
  startIntake(token: string, userId: string, idempotencyKey: string): Promise<Assessment>;
  /** assessment: submitAssessment — completes the journey's intake step asynchronously */
  submit(token: string, id: string, responses: AssessmentResponse[], idempotencyKey: string): Promise<Assessment>;
}

/**
 * ai-orchestrator (ai.openapi.yaml): the customer's own assistant conversations. The app uses the
 * JSON reply (React Native fetch has no streaming body); the web streams the same endpoint as SSE.
 * The assistant never books or pays: cards link to the normal booking screens.
 */
export interface AssistantApi {
  /** ai: createAiSession */
  createSession(token: string, locale: string): Promise<AssistantSession>;
  /** ai: getAiSession */
  getSession(token: string, id: string): Promise<AssistantSession>;
  /** ai: postAiMessage (JSON reply; replaying the Idempotency-Key returns the stored answer) */
  send(token: string, sessionId: string, content: string, idempotencyKey: string): Promise<AssistantTurn>;
  /**
   * ai: postAiMessage with `Accept: text/event-stream` — the same contract the web BFF pipes through.
   * Resolves with the persisted turn from the terminal `done` event (authoritative content and cards);
   * rejects with ApiError on an `error` event, a non-2xx answer or a stream that ends early.
   */
  stream(
    token: string,
    sessionId: string,
    content: string,
    idempotencyKey: string,
    handlers: StreamHandlers,
    signal?: AbortSignal
  ): Promise<AssistantTurn>;
}

/** profile-service: the customer's own medical records, consent grants and access history. */
export interface RecordsApi {
  /** profile: listRecords */
  list(token: string): Promise<RecordList>;
  /** profile: uploadRecord (multipart; PDF, JPEG or PNG) */
  upload(token: string, input: RecordUploadInput, idempotencyKey: string): Promise<MedicalRecord>;
  /** profile: deleteRecord (any share of it ends immediately) */
  remove(token: string, id: string): Promise<void>;
  /** profile: downloadRecord — URL for an authenticated download (Authorization header required) */
  contentUrl(id: string): string;
  /** profile: listRecordGrants */
  grants(token: string): Promise<RecordGrant[]>;
  /** profile: createRecordGrant */
  share(token: string, body: RecordGrantCreate, idempotencyKey: string): Promise<RecordGrant>;
  /** profile: revokeRecordGrant (idempotent, immediate) */
  revoke(token: string, grantId: string): Promise<RecordGrant>;
  /** profile: listRecordAccessLog */
  accessLog(token: string, limit?: number): Promise<RecordAccessLogEntry[]>;
}

/**
 * provider-service, for an account that owns (or is invited to own) a doctor profile. The profile is
 * managed in the web provider portal; the app shows it and accepts claim invitations.
 */
export interface PracticeApi {
  /** provider: getMyProvider — null when this account has no profile */
  mine(token: string): Promise<Provider | null>;
  /** provider: previewProviderClaim */
  previewClaim(token: string, claimToken: string): Promise<ClaimPreview>;
  /** provider: acceptProviderClaim — the signed-in account must use the invited e-mail */
  acceptClaim(token: string, claimToken: string): Promise<ClaimResult>;
}

export interface ApiClient {
  identity: IdentityApi;
  directory: DirectoryApi;
  practice: PracticeApi;
  appointments: AppointmentsApi;
  concierge: ConciergeApi;
  notifications: NotificationsApi;
  journeys: JourneysApi;
  assessments: AssessmentsApi;
  assistant: AssistantApi;
  records: RecordsApi;
}

export interface ApiClientOptions {
  identityBaseUrl: string;
  providerBaseUrl: string;
  appointmentBaseUrl?: string;
  conciergeBaseUrl?: string;
  notificationBaseUrl?: string;
  journeyBaseUrl?: string;
  assessmentBaseUrl?: string;
  aiBaseUrl?: string;
  profileBaseUrl?: string;
  fetch: FetchLike;
  /** a fetch whose Response.body is a readable stream (expo/fetch in the app); defaults to `fetch` */
  streamFetch?: FetchLike;
  cache?: PublicCache;
}

export function createApiClient(opts: ApiClientOptions): ApiClient {
  const { identityBaseUrl: ID, providerBaseUrl: PV, cache } = opts;
  const f = opts.fetch;

  async function publicGet<T>(path: string, query?: Query): Promise<PublicResult<T>> {
    const key = buildUrl('', path, query);
    try {
      const data = await request<T>(f, PV, path, { query });
      if (cache) await cache.put(key, data).catch(() => undefined);
      return { data, fromCache: false };
    } catch (e) {
      if (cache && e instanceof ApiError && e.isNetwork) {
        const hit = await cache.get<T>(key);
        if (hit) return { data: hit.value, fromCache: true, storedAt: hit.storedAt };
      }
      throw e;
    }
  }

  const identity: IdentityApi = {
    register: (body, idempotencyKey) =>
      request<TokenResponse>(f, ID, '/v1/auth/register', {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': idempotencyKey },
      }),
    login: (body) => request<TokenResponse>(f, ID, '/v1/auth/login', { method: 'POST', body }),
    refresh: (refreshToken) =>
      request<TokenResponse>(f, ID, '/v1/auth/refresh', {
        method: 'POST',
        body: { refresh_token: refreshToken },
      }),
    logout: async (accessToken) => {
      await request<void>(f, ID, '/v1/auth/logout', { method: 'POST', accessToken });
    },
    listSessions: (accessToken, cursor) =>
      request<Page<Session>>(f, ID, '/v1/sessions', { accessToken, query: { limit: 50, cursor } }),
    deleteAccount: async (accessToken, password) => {
      await request<void>(f, ID, '/v1/auth/delete-account', { method: 'POST', accessToken, body: { password } });
    },
    revokeSession: async (accessToken, sessionId) => {
      await request<void>(f, ID, `/v1/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        accessToken,
      });
    },
    getMe: (accessToken) => request<Account>(f, ID, '/v1/auth/me', { accessToken }),
    requestEmailVerification: (accessToken, locale) =>
      request<{ status: 'sent' | 'already_verified' | 'not_email' }>(f, ID, '/v1/auth/email-verification', {
        method: 'POST',
        accessToken,
        body: locale ? { locale } : {},
      }),
    updateMe: (accessToken, body) => request<Account>(f, ID, '/v1/auth/me', { method: 'PATCH', accessToken, body }),
    checkUsername: (accessToken, username) =>
      request<UsernameCheck>(f, ID, '/v1/auth/username-check', { accessToken, query: { username } }),
    uploadAvatar: async (accessToken, file) => {
      const body = await (await f(file.uri)).blob();
      return requestRaw<Account>(f, buildUrl(ID, '/v1/auth/me/avatar'), {
        method: 'PUT',
        headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}`, 'Content-Type': file.type },
        body,
      }, 60000);
    },
    removeAvatar: (accessToken) => request<Account>(f, ID, '/v1/auth/me/avatar', { method: 'DELETE', accessToken }),
    avatarUrl: (key) => buildUrl(ID, `/v1/people/avatars/${enc(key)}`),
  };

  const directory: DirectoryApi = {
    searchProviders: (q) => publicGet('/v1/providers', { ...q }),
    getProvider: (id) => publicGet(`/v1/providers/${encodeURIComponent(id)}`),
    searchFacilities: (q) => publicGet('/v1/facilities', { ...q }),
    getFacility: (id) => publicGet(`/v1/facilities/${encodeURIComponent(id)}`),
    listBranches: (facilityId) => publicGet(`/v1/facilities/${encodeURIComponent(facilityId)}/branches`),
    getOperatingHours: (branchId) => publicGet(`/v1/branches/${encodeURIComponent(branchId)}/operating-hours`),
    listServices: (q) => publicGet('/v1/services', { ...q }),
    getService: (id) => publicGet(`/v1/services/${encodeURIComponent(id)}`),
  };

  const AP = opts.appointmentBaseUrl ?? PV;
  const CO = opts.conciergeBaseUrl ?? PV;
  const NO = opts.notificationBaseUrl ?? PV;
  const enc = encodeURIComponent;

  const appointments: AppointmentsApi = {
    listSlots: (serviceId, from, to) => request(f, AP, `/v1/services/${enc(serviceId)}/slots`, { query: { from, to } }),
    list: (accessToken, q) => request(f, AP, '/v1/appointments', { accessToken, query: { limit: 50, ...q } }),
    get: (accessToken, id) => request(f, AP, `/v1/appointments/${enc(id)}`, { accessToken }),
    hold: (accessToken, body, key) =>
      request(f, AP, '/v1/appointments', { method: 'POST', accessToken, body: { ...body, channel: 'app' }, headers: { 'Idempotency-Key': key } }),
    transition: (accessToken, id, transition, key, reason_code) =>
      request(f, AP, `/v1/appointments/${enc(id)}/status`, {
        method: 'POST',
        accessToken,
        body: reason_code ? { transition, reason_code } : { transition },
        headers: { 'Idempotency-Key': key },
      }),
    reschedule: (accessToken, id, scheduled_at, key) =>
      request(f, AP, `/v1/appointments/${enc(id)}/reschedule`, {
        method: 'POST',
        accessToken,
        body: { scheduled_at },
        headers: { 'Idempotency-Key': key },
      }),
    transitions: (accessToken, id) => request(f, AP, `/v1/appointments/${enc(id)}/transitions`, { accessToken }),
  };

  const concierge: ConciergeApi = {
    create: (accessToken, body, key) =>
      request(f, CO, '/v1/concierge/cases', { method: 'POST', accessToken, body, headers: { 'Idempotency-Key': key } }),
    listMine: (accessToken, cursor) => request(f, CO, '/v1/concierge/cases', { accessToken, query: { limit: 50, cursor } }),
    get: (accessToken, id) => request(f, CO, `/v1/concierge/cases/${enc(id)}`, { accessToken }),
    cancel: (accessToken, id) =>
      request(f, CO, `/v1/concierge/cases/${enc(id)}/transitions`, { method: 'POST', accessToken, body: { to_status: 'cancelled' } }),
    options: (accessToken, id) => request(f, CO, `/v1/concierge/cases/${enc(id)}/options`, { accessToken }),
    selectOption: (accessToken, id, optionId) =>
      request(f, CO, `/v1/concierge/cases/${enc(id)}/options/${enc(optionId)}/select`, { method: 'POST', accessToken }),
    messages: (accessToken, id, cursor) =>
      request(f, CO, `/v1/concierge/cases/${enc(id)}/messages`, { accessToken, query: { limit: 100, cursor } }),
    postMessage: (accessToken, id, body) =>
      request(f, CO, `/v1/concierge/cases/${enc(id)}/messages`, { method: 'POST', accessToken, body: { body } }),
    markRead: async (accessToken, id) => {
      await request<unknown>(f, CO, `/v1/concierge/cases/${enc(id)}/messages/read`, { method: 'POST', accessToken, body: {} });
    },
  };

  const notifications: NotificationsApi = {
    inbox: (accessToken, q) => request(f, NO, '/v1/notifications', { accessToken, query: { limit: 50, ...q } }),
    unreadCount: (accessToken) => request(f, NO, '/v1/notifications/unread-count', { accessToken }),
    markRead: (accessToken, id) => request(f, NO, `/v1/notifications/${enc(id)}/read`, { method: 'POST', accessToken }),
    markAllRead: (accessToken) => request(f, NO, '/v1/notifications/read-all', { method: 'POST', accessToken }),
    preferences: (accessToken, userId) => request(f, NO, `/v1/notifications/preferences/${enc(userId)}`, { accessToken }),
    updatePreferences: (accessToken, userId, body) =>
      request(f, NO, `/v1/notifications/preferences/${enc(userId)}`, { method: 'PUT', accessToken, body }),
    registerDevice: (accessToken, platform, token) =>
      request(f, NO, '/v1/notification-devices', { method: 'POST', accessToken, body: { platform, token } }),
    deleteDevice: async (accessToken, id) => {
      await request<void>(f, NO, `/v1/notification-devices/${enc(id)}`, { method: 'DELETE', accessToken });
    },
  };

  const JO = opts.journeyBaseUrl ?? PV;
  const AS = opts.assessmentBaseUrl ?? PV;

  const journeys: JourneysApi = {
    create: (accessToken, body, key) =>
      request(f, JO, '/v1/journeys', { method: 'POST', accessToken, body, headers: { 'Idempotency-Key': key } }),
    getActive: async (accessToken, userId) => {
      try {
        return await request<Journey>(f, JO, `/v1/journeys/${enc(userId)}`, { accessToken });
      } catch (e) {
        // 404 is the normal "no journey yet" answer, not a failure.
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    roadmap: (accessToken, journeyId) => request(f, JO, `/v1/journeys/${enc(journeyId)}/roadmap`, { accessToken }),
    nextActions: (accessToken, journeyId) => request(f, JO, `/v1/journeys/${enc(journeyId)}/next-actions`, { accessToken }),
    completeMilestone: (accessToken, journeyId, milestoneId, key) =>
      request(f, JO, `/v1/journeys/${enc(journeyId)}/milestones/${enc(milestoneId)}/complete`, {
        method: 'POST',
        accessToken,
        headers: { 'Idempotency-Key': key },
      }),
    close: (accessToken, journeyId) => request(f, JO, `/v1/journeys/${enc(journeyId)}/close`, { method: 'POST', accessToken }),
    referrals: (accessToken, journeyId) =>
      request(f, JO, `/v1/referrals?view=customer&journey_id=${enc(journeyId)}&limit=50`, { accessToken }),
    decideReferral: (accessToken, referralId, decision, key) =>
      request(f, JO, `/v1/referrals/${enc(referralId)}/customer-decision`, {
        method: 'POST',
        accessToken,
        body: { decision },
        headers: { 'Idempotency-Key': key },
      }),
  };

  const assessments: AssessmentsApi = {
    startIntake: (accessToken, userId, key) =>
      request(f, AS, '/v1/assessments', {
        method: 'POST',
        accessToken,
        body: { user_id: userId, kind: 'intake' },
        headers: { 'Idempotency-Key': key },
      }),
    submit: (accessToken, id, responses, key) =>
      request(f, AS, `/v1/assessments/${enc(id)}/submit`, {
        method: 'POST',
        accessToken,
        body: { responses },
        headers: { 'Idempotency-Key': key },
      }),
  };

  const AI = opts.aiBaseUrl ?? PV;
  const assistant: AssistantApi = {
    createSession: (accessToken, locale) => request(f, AI, '/v1/ai/sessions', { method: 'POST', accessToken, body: { locale } }),
    getSession: (accessToken, id) => request(f, AI, `/v1/ai/sessions/${enc(id)}`, { accessToken }),
    send: (accessToken, sessionId, content, key) =>
      request(f, AI, `/v1/ai/sessions/${enc(sessionId)}/messages`, {
        method: 'POST',
        accessToken,
        body: { content },
        headers: { 'Idempotency-Key': key },
        // A turn may run several verified lookups; the service caps it at 90 s.
        timeoutMs: 95000,
      }),
    stream: (accessToken, sessionId, content, key, handlers, signal) =>
      streamTurn(opts.streamFetch ?? f, buildUrl(AI, `/v1/ai/sessions/${enc(sessionId)}/messages`), accessToken, content, key, handlers, signal),
  };

  const PR = opts.profileBaseUrl ?? PV;
  const records: RecordsApi = {
    list: (accessToken) => request(f, PR, '/v1/records', { accessToken }),
    upload: async (accessToken, input, key) => {
      const form = new FormData();
      // React Native's FormData streams a local file from { uri, name, type }.
      form.append('file', { uri: input.file.uri, name: input.file.name, type: input.file.type } as unknown as Blob);
      form.append('title', input.title);
      form.append('type', input.type);
      if (input.document_date) form.append('document_date', input.document_date);
      if (input.note) form.append('note', input.note);
      return requestRaw<MedicalRecord>(f, buildUrl(PR, '/v1/records'), {
        method: 'POST',
        headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}`, 'Idempotency-Key': key },
        body: form,
      }, 120000);
    },
    remove: async (accessToken, id) => {
      await request<void>(f, PR, `/v1/records/${enc(id)}`, { method: 'DELETE', accessToken });
    },
    contentUrl: (id) => buildUrl(PR, `/v1/records/${enc(id)}/content`),
    grants: async (accessToken) => (await request<{ data: RecordGrant[] }>(f, PR, '/v1/record-grants', { accessToken })).data,
    share: (accessToken, body, key) =>
      request(f, PR, '/v1/record-grants', { method: 'POST', accessToken, body, headers: { 'Idempotency-Key': key } }),
    revoke: (accessToken, grantId) => request(f, PR, `/v1/record-grants/${enc(grantId)}/revoke`, { method: 'POST', accessToken, body: {} }),
    accessLog: async (accessToken, limit = 100) =>
      (await request<{ data: RecordAccessLogEntry[] }>(f, PR, '/v1/record-access-log', { accessToken, query: { limit } })).data,
  };

  const practice: PracticeApi = {
    mine: async (token) => {
      try {
        return await request<Provider>(f, PV, '/v1/providers/me', { accessToken: token });
      } catch (e) {
        if (e instanceof ApiError && e.code === 'not_found') return null;
        throw e;
      }
    },
    previewClaim: (token, claimToken) =>
      request<ClaimPreview>(f, PV, '/v1/provider-invitations/preview', { method: 'POST', accessToken: token, body: { token: claimToken } }),
    acceptClaim: (token, claimToken) =>
      request<ClaimResult>(f, PV, '/v1/provider-invitations/accept', { method: 'POST', accessToken: token, body: { token: claimToken } }),
  };

  return { identity, directory, practice, appointments, concierge, notifications, journeys, assessments, assistant, records };
}

/** Non-JSON request body (multipart). Same error mapping as `request`. */
async function requestRaw<T>(f: FetchLike, url: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await f(url, { ...init, signal: controller.signal });
  } catch (e) {
    throw new ApiError({ status: 0, code: controller.signal.aborted ? 'timeout' : 'network_error', detail: e instanceof Error ? e.message : String(e) });
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  if (!res.ok) throw parseErrorBody(res.status, json);
  return json as T;
}

async function streamTurn(
  f: FetchLike,
  url: string,
  accessToken: string,
  content: string,
  key: string,
  handlers: StreamHandlers,
  signal?: AbortSignal
): Promise<AssistantTurn> {
  let res: Response;
  try {
    res = await f(url, {
      method: 'POST',
      headers: {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'Idempotency-Key': key,
      },
      body: JSON.stringify({ content }),
      signal,
    });
  } catch (e) {
    throw new ApiError({ status: 0, code: 'network_error', detail: e instanceof Error ? e.message : String(e) });
  }
  const type = res.headers?.get?.('content-type') ?? '';
  if (!res.ok || !type.includes('text/event-stream') || !res.body) {
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    if (!res.ok) throw parseErrorBody(res.status, json);
    // A replayed Idempotency-Key (or a proxy that dropped the stream) answers with the JSON turn.
    if (json && typeof json === 'object' && 'content' in json) {
      handlers.onText?.(String((json as AssistantTurn).content));
      return json as AssistantTurn;
    }
    throw new ApiError({ status: 0, code: 'network_error', detail: 'stream unavailable' });
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let streamed = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSseChunk(buffer);
      buffer = parsed.rest;
      for (const { event, data } of parsed.events) {
        if (event === 'status' && typeof data.tool === 'string') handlers.onStatus?.(data.tool);
        else if (event === 'delta' && typeof data.text === 'string') {
          streamed += data.text;
          handlers.onText?.(streamed);
        } else if (event === 'replace' && typeof data.text === 'string') {
          streamed = data.text;
          handlers.onText?.(streamed);
        } else if (event === 'done' && data.turn && typeof data.turn === 'object') {
          return data.turn as AssistantTurn;
        } else if (event === 'error') {
          const limited = data.code === 'rate_limited';
          throw new ApiError({
            status: limited ? 429 : 503,
            code: limited ? 'rate_limited' : 'service_unavailable',
            detail: typeof data.code === 'string' ? data.code : undefined,
          });
        }
      }
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
  throw new ApiError({ status: 0, code: 'network_error', detail: 'stream ended before the reply finished' });
}
