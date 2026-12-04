import { createApiClient } from '../api/client';
import { ApiError, parseErrorBody } from '../api/errors';
import { request } from '../api/http';
import { isCacheablePublicPath, PublicCache } from '../cache/publicCache';
import { createMemoryStore } from '../storage/fileStore';
import { jsonResponse } from '../testing/helpers';

describe('error states', () => {
  it('parses RFC 9457 problem details', () => {
    const e = parseErrorBody(409, { code: 'conflict', title: 'Conflict', status: 409, trace_id: 't-1', detail: 'Identifier already registered' });
    expect(e).toMatchObject({ status: 409, code: 'conflict', traceId: 't-1', detail: 'Identifier already registered' });
  });

  it('parses FastAPI-wrapped problem details', () => {
    const e = parseErrorBody(401, { detail: { code: 'unauthorized', title: 'Unauthorized', status: 401, trace_id: 't-2' } });
    expect(e).toMatchObject({ code: 'unauthorized', traceId: 't-2' });
  });

  it('parses request validation errors into field errors', () => {
    const e = parseErrorBody(422, { detail: [{ loc: ['body', 'password'], msg: 'too short', type: 'string_too_short' }] });
    expect(e.code).toBe('validation_error');
    expect(e.fieldErrors).toEqual([{ field: 'password', code: 'string_too_short', message: 'too short' }]);
  });

  it('maps unknown bodies by status', () => {
    expect(parseErrorBody(503, 'oops').code).toBe('service_unavailable');
    expect(parseErrorBody(500, undefined).code).toBe('internal_error');
  });

  it('turns fetch failures into network errors', async () => {
    const f = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(request(f, 'http://x', '/v1/providers')).rejects.toMatchObject({ code: 'network_error', status: 0 });
  });

  it('sends bearer token and JSON body', async () => {
    const f = jest.fn(async (_url: string, _init?: RequestInit) => jsonResponse(204));
    await request(f, 'https://api', '/v1/auth/logout', { method: 'POST', accessToken: 'tok', body: { a: 1 } });
    const init = f.mock.calls[0]![1]!;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(init.body).toBe('{"a":1}');
  });
});

describe('public directory cache', () => {
  it('only accepts public directory paths and never authenticated responses', () => {
    expect(isCacheablePublicPath('/v1/providers?limit=3', false)).toBe(true);
    expect(isCacheablePublicPath('/v1/services?provider_id=1', false)).toBe(true);
    expect(isCacheablePublicPath('/v1/providers?limit=3', true)).toBe(false);
    expect(isCacheablePublicPath('/v1/providers/me', false)).toBe(false);
    expect(isCacheablePublicPath('/v1/sessions', false)).toBe(false);
    expect(isCacheablePublicPath('/v1/profiles/U1', false)).toBe(false);
    expect(isCacheablePublicPath('/v1/assessments', false)).toBe(false);
  });

  it('refuses to store non-public content', async () => {
    const cache = new PublicCache(createMemoryStore());
    await expect(cache.put('/v1/sessions', {})).rejects.toThrow(/non-public/);
  });

  it('falls back to cached public content when offline, and flags it', async () => {
    const store = createMemoryStore();
    const cache = new PublicCache(store, 1000, () => 5000);
    const page = { data: [{ id: 'P1' }], page: { limit: 20, has_more: false } };
    const online = jest.fn(async () => jsonResponse(200, page));
    const client = createApiClient({ identityBaseUrl: 'http://i', providerBaseUrl: 'http://p', fetch: online, cache });
    await expect(client.directory.searchProviders({ limit: 20 })).resolves.toEqual({ data: page, fromCache: false });

    const offline = createApiClient({
      identityBaseUrl: 'http://i',
      providerBaseUrl: 'http://p',
      fetch: async () => {
        throw new TypeError('Network request failed');
      },
      cache,
    });
    await expect(offline.directory.searchProviders({ limit: 20 })).resolves.toEqual({ data: page, fromCache: true, storedAt: 5000 });
  });

  it('does not mask server errors with cached data', async () => {
    const cache = new PublicCache(createMemoryStore());
    await cache.put('/v1/providers/P1', { id: 'P1' });
    const client = createApiClient({
      identityBaseUrl: 'http://i',
      providerBaseUrl: 'http://p',
      fetch: async () => jsonResponse(404, { code: 'not_found', title: 'Not found', status: 404, trace_id: 't' }),
      cache,
    });
    await expect(client.directory.getProvider('P1')).rejects.toBeInstanceOf(ApiError);
  });

  it('identity calls are never cached', async () => {
    const store = createMemoryStore();
    const client = createApiClient({
      identityBaseUrl: 'http://i',
      providerBaseUrl: 'http://p',
      fetch: async () => jsonResponse(200, { data: [{ id: 'S1' }], page: { limit: 50, has_more: false } }),
      cache: new PublicCache(store),
    });
    await client.identity.listSessions('tok');
    expect(store.dump()).toEqual({});
  });
});

describe('identity account profile', () => {
  it('reads and updates the account holder details with the bearer token', async () => {
    const account = { id: 'u1', account_number: 'AEU2611251403001', email: 'a@b.co', full_name: 'Sara', phone: null, country: 'AE', account_type: 'user', locale: 'en', created_at: '2026-11-25T10:03:00Z' };
    const f = jest.fn(async (_url: string, _init?: RequestInit) => jsonResponse(200, account));
    const client = createApiClient({ identityBaseUrl: 'http://i', providerBaseUrl: 'http://p', fetch: f });
    await expect(client.identity.getMe('tok')).resolves.toEqual(account);
    await client.identity.updateMe('tok', { full_name: 'Sara A', phone: '' });
    const [getUrl, getInit] = f.mock.calls[0]!;
    const [patchUrl, patchInit] = f.mock.calls[1]!;
    expect(getUrl).toBe('http://i/v1/auth/me');
    expect(new Headers(getInit!.headers).get('Authorization')).toBe('Bearer tok');
    expect(patchUrl).toBe('http://i/v1/auth/me');
    expect(patchInit!.method).toBe('PATCH');
    expect(JSON.parse(String(patchInit!.body))).toEqual({ full_name: 'Sara A', phone: '' });
  });

  it('checks usernames, uploads the photo as the raw body and builds the photo URL', async () => {
    const f = jest.fn(async (url: string, _init?: RequestInit) => {
      if (url === 'file:///tmp/me.jpg') return { blob: async () => 'JPEG-BYTES' } as unknown as Response;
      if (url.includes('username-check')) return jsonResponse(200, { username: 'sara.a', available: false, reason: 'taken' });
      return jsonResponse(200, { id: 'u1', avatar_key: 'a'.repeat(32) });
    });
    const client = createApiClient({ identityBaseUrl: 'http://i', providerBaseUrl: 'http://p', fetch: f });
    await expect(client.identity.checkUsername('tok', 'Sara.A')).resolves.toMatchObject({ available: false, reason: 'taken' });
    expect(f.mock.calls[0]![0]).toBe('http://i/v1/auth/username-check?username=Sara.A');
    await client.identity.uploadAvatar('tok', { uri: 'file:///tmp/me.jpg', type: 'image/jpeg' });
    const [putUrl, putInit] = f.mock.calls[2]!;
    expect(putUrl).toBe('http://i/v1/auth/me/avatar');
    expect(putInit!.method).toBe('PUT');
    expect(putInit!.body).toBe('JPEG-BYTES');
    const headers = new Headers(putInit!.headers);
    expect(headers.get('Content-Type')).toBe('image/jpeg');
    expect(headers.get('Authorization')).toBe('Bearer tok');
    await client.identity.removeAvatar('tok');
    expect(f.mock.calls[3]![1]!.method).toBe('DELETE');
    expect(client.identity.avatarUrl('b'.repeat(32))).toBe(`http://i/v1/people/avatars/${'b'.repeat(32)}`);
  });
});

describe('practice (doctor profile)', () => {
  it('returns null when the account has no profile and posts claim tokens with the bearer', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const responses = [
      jsonResponse(404, { code: 'not_found', title: 'Not found', status: 404 }),
      jsonResponse(200, { provider_id: 'P1', display_name: 'Dr. Sara', title: null, type: 'doctor', specialties: [], email: 'sara@example.com', status: 'pending' }),
      jsonResponse(200, { provider_id: 'P1', display_name: 'Dr. Sara' }),
    ];
    const f = jest.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return responses.shift()!;
    });
    const client = createApiClient({ identityBaseUrl: 'http://i', providerBaseUrl: 'http://p', fetch: f });
    expect(await client.practice.mine('tok')).toBeNull();
    expect((await client.practice.previewClaim('tok', 'claim-token-abcdefghijkl')).status).toBe('pending');
    expect((await client.practice.acceptClaim('tok', 'claim-token-abcdefghijkl')).provider_id).toBe('P1');
    expect(calls.map((c) => c.url)).toEqual(['http://p/v1/providers/me', 'http://p/v1/provider-invitations/preview', 'http://p/v1/provider-invitations/accept']);
    expect(JSON.parse(String(calls[2]!.init!.body))).toEqual({ token: 'claim-token-abcdefghijkl' });
    expect((calls[2]!.init!.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });
});
