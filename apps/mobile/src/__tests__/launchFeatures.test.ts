import { createApiClient } from '../api/client';
import { ApiError } from '../api/errors';
import { checkRecordFile, contentTypeOf, MAX_RECORD_BYTES } from '../api/recordsTypes';
import { parseSseChunk } from '../assistant/sse';
import { entityPath, resolveLink } from '../linking/resolve';
import { isOnline } from '../net/online';
import { jsonResponse } from '../testing/helpers';

jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => ({})), addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })) }));

const ID = '01SERVICE0000000000000001';

describe('deep links', () => {
  it.each([
    [`https://healuxa.ae/en/book/${ID}`, `/book/${ID}`],
    [`https://healuxa.ae/ar/account/bookings/${ID}`, `/appointments/${ID}`],
    [`https://healuxa.ae/fa/account/concierge/${ID}`, `/concierge/${ID}`],
    ['https://healuxa.ae/en/account/records', '/records'],
    [`https://www.healuxa.ae/en/providers/${ID}`, `/providers/${ID}`],
    ['https://healuxa.ae/en/services?category=dental&utm_source=ig&utm_campaign=summer', '/services?category=dental'],
    ['https://healuxa.ae/en/medical-travel?utm_campaign=gcc', '/concierge/new?category=medical_travel'],
    [`healuxa://appointments/${ID}`, `/appointments/${ID}`],
    ['healuxa://records', '/records'],
    [`/concierge/${ID}`, `/concierge/${ID}`],
    [`healuxa://account/bookings/${ID}`, `/appointments/${ID}`],
    ['https://evil.example/en/book/x', '/'],
    ['http://healuxa.ae/en/account/records', '/'],
    ['https://healuxa.ae/en/book/../../etc', '/'],
    ['https://healuxa.ae/en/services?category=%3Cscript%3E', '/services'],
    ['not a url', '/'],
    ['https://healuxa.ae/fa/provider/claim/abcdefghijklmnopqrstuvwxyz_-0123456789', '/provider/claim/abcdefghijklmnopqrstuvwxyz_-0123456789'],
    ['healuxa://provider/claim/abcdefghijklmnopqrstuvwxyz0123', '/provider/claim/abcdefghijklmnopqrstuvwxyz0123'],
    ['https://healuxa.ae/en/provider/claim/short', '/'],
    ['https://healuxa.ae/en/provider/claim/abcdefghijklmnopqrstuvwxyz?utm_campaign=x', '/provider/claim/abcdefghijklmnopqrstuvwxyz'],
  ])('%s → %s', (url, path) => {
    expect(resolveLink(url).path).toBe(path);
  });

  it('keeps the campaign and locale for attribution', () => {
    expect(resolveLink('https://healuxa.ae/ar/services?utm_campaign=ramadan')).toMatchObject({ locale: 'ar', campaign: 'ramadan' });
  });

  it('maps inbox / push entities', () => {
    expect(entityPath('appointment', ID)).toBe(`/appointments/${ID}`);
    expect(entityPath('record_grant', ID)).toBe('/records');
    expect(entityPath('appointment', '../x')).toBeNull();
    expect(entityPath('unknown', ID)).toBeNull();
  });
});

describe('records files', () => {
  it('accepts PDF, JPEG and PNG up to 10 MB', () => {
    expect(checkRecordFile({ type: 'application/pdf', size: 1000 })).toEqual({ ok: true });
    expect(checkRecordFile({ type: 'image/png', size: MAX_RECORD_BYTES })).toEqual({ ok: true });
    expect(checkRecordFile({ type: 'image/jpeg', size: MAX_RECORD_BYTES + 1 })).toEqual({ ok: false, reason: 'size' });
    expect(checkRecordFile({ type: 'image/heic' as never, size: 10 })).toEqual({ ok: false, reason: 'type' });
    expect(checkRecordFile({ type: 'image/png', size: 0 })).toEqual({ ok: false, reason: 'empty' });
  });

  it('derives the type from the mime type or extension', () => {
    expect(contentTypeOf('image/jpg', null)).toBe('image/jpeg');
    expect(contentTypeOf(null, 'Scan.PDF')).toBe('application/pdf');
    expect(contentTypeOf('application/octet-stream', 'x.heic')).toBeNull();
  });
});

describe('network state', () => {
  it('treats unknown reachability as online', () => {
    expect(isOnline({ isConnected: true, isInternetReachable: undefined })).toBe(true);
    expect(isOnline({ isConnected: true, isInternetReachable: false })).toBe(false);
    expect(isOnline({ isConnected: false, isInternetReachable: true })).toBe(false);
  });
});

function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  let i = 0;
  return {
    ok: status < 300,
    status,
    headers: { get: (h: string) => (h.toLowerCase() === 'content-type' ? 'text/event-stream; charset=utf-8' : null) },
    body: {
      getReader: () => ({
        read: async () => (i < chunks.length ? { done: false, value: encoder.encode(chunks[i++]) } : { done: true, value: undefined }),
        cancel: async () => undefined,
      }),
    },
    text: async () => '',
  } as unknown as Response;
}

describe('assistant streaming', () => {
  const turn = { id: 'T1', role: 'assistant', content: 'Final answer.', cards: [{ kind: 'handoff', href: '/concierge' }], created_at: '2030-01-01T00:00:00Z' };

  it('parses split SSE blocks and keeps the remainder', () => {
    const { events, rest } = parseSseChunk('event: delta\ndata: {"text":"Hel"}\n\nevent: delta\r\ndata: {"text":"lo"}\r\n\r\nevent: do');
    expect(events.map((e) => e.data.text)).toEqual(['Hel', 'lo']);
    expect(rest).toBe('event: do');
  });

  it('streams deltas, honours a guardrail replace and resolves with the persisted turn', async () => {
    const seen: string[] = [];
    let req: { url: string; init?: RequestInit } | undefined;
    const client = createApiClient({
      identityBaseUrl: 'http://i',
      providerBaseUrl: 'http://p',
      aiBaseUrl: 'http://ai',
      fetch: async () => jsonResponse(500),
      streamFetch: async (url, init) => {
        req = { url, init };
        return sseResponse([
          'event: turn\ndata: {"user_turn_id":"U1"}\n\nevent: status\ndata: {"tool":"search_services"}\n\nevent: delta\ndata: {"te',
          'xt":"Draft "}\n\nevent: delta\ndata: {"text":"text"}\n\n',
          'event: replace\ndata: {"text":"Safe text"}\n\n',
          `event: done\ndata: ${JSON.stringify({ turn })}\n\n`,
        ]);
      },
    });
    const statuses: string[] = [];
    const reply = await client.assistant.stream('tok', 'S1', 'hi', 'key-1', { onText: (t) => seen.push(t), onStatus: (s) => statuses.push(s) });
    expect(reply).toEqual(turn);
    expect(seen).toEqual(['Draft ', 'Draft text', 'Safe text']);
    expect(statuses).toEqual(['search_services']);
    expect(req?.url).toBe('http://ai/v1/ai/sessions/S1/messages');
    const headers = req?.init?.headers as Record<string, string>;
    expect(headers.Accept).toBe('text/event-stream');
    expect(headers['Idempotency-Key']).toBe('key-1');
    expect(headers.Authorization).toBe('Bearer tok');
  });

  it('turns an error event into ApiError and an early end into a network error', async () => {
    const mk = (chunks: string[]) =>
      createApiClient({ identityBaseUrl: 'http://i', providerBaseUrl: 'http://p', fetch: async () => jsonResponse(500), streamFetch: async () => sseResponse(chunks) });
    await expect(mk(['event: error\ndata: {"code":"rate_limited"}\n\n']).assistant.stream('t', 'S', 'x', 'k', {})).rejects.toMatchObject({ status: 429 });
    const early = mk(['event: delta\ndata: {"text":"half"}\n\n']).assistant.stream('t', 'S', 'x', 'k', {});
    await expect(early).rejects.toBeInstanceOf(ApiError);
    await expect(early).rejects.toMatchObject({ code: 'network_error' });
  });

  it('maps a non-2xx answer to the problem-details error', async () => {
    const client = createApiClient({
      identityBaseUrl: 'http://i',
      providerBaseUrl: 'http://p',
      fetch: async () => jsonResponse(500),
      streamFetch: async () => ({ ...jsonResponse(503, { code: 'service_unavailable', title: 'down' }), headers: { get: () => 'application/json' } }) as unknown as Response,
    });
    await expect(client.assistant.stream('t', 'S', 'x', 'k', {})).rejects.toMatchObject({ status: 503 });
  });
});

describe('records client', () => {
  type Call = { url: string; init?: RequestInit };
  const setup = (respond: (url: string, init?: RequestInit) => Response) => {
    const calls: Call[] = [];
    const client = createApiClient({
      identityBaseUrl: 'http://i',
      providerBaseUrl: 'http://p',
      profileBaseUrl: 'http://profile',
      fetch: async (url, init) => {
        calls.push({ url, init });
        return respond(url, init);
      },
    });
    return { client, calls };
  };

  it('uploads multipart with the idempotency key and maps 413', async () => {
    const { client, calls } = setup(() => jsonResponse(413, { code: 'validation_error', title: 'too large' }));
    const file = { uri: 'file:///tmp/a.pdf', name: 'a.pdf', type: 'application/pdf' as const, size: 10 };
    await expect(client.records.upload('tok', { file, title: 'Lab', type: 'lab_result', document_date: '2026-11-01' }, 'k-1')).rejects.toMatchObject({ status: 413 });
    expect(calls[0]!.url).toBe('http://profile/v1/records');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(calls[0]!.init?.body).toBeInstanceOf(FormData);
    const headers = calls[0]!.init?.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBe('k-1');
    expect(headers['Content-Type']).toBeUndefined(); // the runtime sets the multipart boundary
    const form = calls[0]!.init?.body as FormData;
    expect(form.get('title')).toBe('Lab');
    expect(form.get('document_date')).toBe('2026-11-01');
  });

  it('shares, revokes and reads the access log', async () => {
    const { client, calls } = setup((url) => (url.includes('access-log') ? jsonResponse(200, { data: [], page: {} }) : jsonResponse(201, { id: 'G1' })));
    await client.records.share('tok', { grantee_type: 'provider', grantee_id: ID, record_ids: [ID], purpose: 'consultation', expires_in_days: 30 }, 'k-2');
    await client.records.revoke('tok', 'G1');
    await client.records.accessLog('tok', 50);
    expect(calls.map((c) => `${c.init?.method ?? 'GET'} ${c.url}`)).toEqual([
      'POST http://profile/v1/record-grants',
      'POST http://profile/v1/record-grants/G1/revoke',
      'GET http://profile/v1/record-access-log?limit=50',
    ]);
    expect(JSON.parse(String(calls[0]!.init?.body))).toMatchObject({ expires_in_days: 30, purpose: 'consultation' });
  });
});

describe('byte sizes in RTL text', () => {
  it('isolates the size as left-to-right', () => {
    const { formatBytes } = jest.requireActual('../api/recordsTypes');
    expect(formatBytes(1536, 'en')).toBe('⁦1.5 KB⁩');
  });
});
