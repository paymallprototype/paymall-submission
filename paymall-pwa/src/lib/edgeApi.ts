import { isSupabaseConfigured, supabase, supabaseAnonKey, supabaseUrl } from './supabase';

export interface MeStore {
  id?: string;
  store_id?: string;
  name: string;
  status: string;
}

export interface MeBusiness {
  role: 'owner' | 'staff' | string;
  store: MeStore;
}

export interface MeCustomer {
  id?: string;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  [key: string]: unknown;
}

export interface MeResponse {
  home: string;
  is_platform_admin?: boolean;
  business?: MeBusiness | null;
  customer?: MeCustomer | null;
  user?: {
    id?: string;
    email?: string | null;
  };
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface EdgeResponse<T = unknown> {
  ok: boolean;
  status: number;
  ms: number;
  data: T | null;
  error: string | null;
}

export function buildEdgeFunctionUrl(baseUrl: string, path: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanPath = path.trim().replace(/^\/+/, '');
  return `${cleanBase}/functions/v1/${cleanPath}`;
}

export function isOwnerOrStaffRole(role: string | null | undefined): boolean {
  const normalized = (role || '').trim().toLowerCase();
  return normalized === 'owner' || normalized === 'staff';
}

export function hasOwnerOrStaffRole(me: MeResponse | null | undefined): boolean {
  if (!me?.business) return false;
  return isOwnerOrStaffRole(me.business.role);
}

export function isMasterAdminUser(me: MeResponse | null | undefined): boolean {
  return Boolean(me?.is_platform_admin);
}

export function getBusinessStoreId(me: MeResponse | null | undefined): string | null {
  return me?.business?.store?.store_id ?? me?.business?.store?.id ?? null;
}

export function canAccessAdminPanel(me: MeResponse | null | undefined): boolean {
  if (!me) return false;
  if (me.is_platform_admin) return true;
  return hasOwnerOrStaffRole(me);
}

export function resolvePostLoginRoute(me: MeResponse | null | undefined): 'admin' | 'home' {
  return canAccessAdminPanel(me) ? 'admin' : 'home';
}

export function getRoleBadgeLabel(me: MeResponse | null | undefined): string {
  if (!me) return 'Guest';
  if (me.is_platform_admin) return 'Platform Admin';
  if (me.business) {
    const role = (me.business.role || '').toLowerCase();
    if (role === 'owner') return 'Store Owner';
    if (role === 'staff') return 'Store Staff';
    return role ? role.charAt(0).toUpperCase() + role.slice(1) : 'Store Staff';
  }
  return 'Customer';
}

function extractErrorMessage(data: unknown, fallbackStatus: number): string {
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const candidate = obj.error ?? obj.message ?? obj.msg ?? obj.error_description;
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  if (typeof data === 'string' && data.trim()) {
    return data.trim();
  }
  return `Request failed (${fallbackStatus})`;
}

export async function callEdgeFunction<T = unknown>(
  path: string,
  options: {
    method?: HttpMethod;
    body?: unknown;
    accessTokenOverride?: string;
  } = {}
): Promise<EdgeResponse<T>> {
  const method = options.method ?? 'GET';

  if (!isSupabaseConfigured || !supabase) {
    return {
      ok: false,
      status: 0,
      ms: 0,
      data: null,
      error: 'Supabase environment variables are not configured.',
    };
  }

  let accessToken = options.accessTokenOverride;
  try {
    if (!accessToken) {
      const { data: sessionData } = await supabase.auth.getSession();
      accessToken = sessionData.session?.access_token;
    }

    if (!accessToken) {
      const { data: refreshed } = await supabase.auth.refreshSession();
      accessToken = refreshed.session?.access_token;
    }
  } catch (err: unknown) {
    return {
      ok: false,
      status: 0,
      ms: 0,
      data: null,
      error: err instanceof Error ? err.message : 'Could not verify authentication session.',
    };
  }

  if (!accessToken) {
    return {
      ok: false,
      status: 401,
      ms: 0,
      data: null,
      error: 'No active authentication session.',
    };
  }

  const cleanPath = path.trim().replace(/^\/+/, '');
  const directUrl = buildEdgeFunctionUrl(supabaseUrl, cleanPath);
  const proxyUrl = `/api/supabase-fn/${cleanPath}`;
  const preferProxy = method === 'PUT' && typeof window !== 'undefined';
  const url = preferProxy ? proxyUrl : directUrl;

  for (let attempt = 0; attempt < 2; attempt++) {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      apikey: supabaseAnonKey,
    };

    const fetchInit: RequestInit = {
      method,
      headers,
    };

    if (method !== 'GET' && method !== 'DELETE' && options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      fetchInit.body = JSON.stringify(options.body);
    }

    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let res: Response;
    try {
      res = await fetch(url, fetchInit);
    } catch (err: unknown) {
      if (!preferProxy && typeof window !== 'undefined') {
        try {
          res = await fetch(proxyUrl, fetchInit);
        } catch {
          res = undefined as unknown as Response;
        }
      } else {
        res = undefined as unknown as Response;
      }
      if (!res) {
        const ms = Math.round(
          (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
        );
        const isMixedContent =
          typeof window !== 'undefined' &&
          window.location?.protocol === 'https:' &&
          /^http:\/\//i.test(supabaseUrl);
        const rawMsg = err instanceof Error ? err.message : 'Network request failed';
        return {
          ok: false,
          status: 0,
          ms,
          data: null,
          error: isMixedContent
            ? `Cannot connect to ${supabaseUrl} over HTTPS preview (mixed content blocked). Use an HTTPS Supabase URL or tunnel.`
            : `Unable to reach backend endpoint (${path}): ${rawMsg}. Check your internet connection, CORS, or Supabase URL.`,
        };
      }
    }

    const ms = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
    );

    if (res.status === 401 && attempt === 0 && !options.accessTokenOverride) {
      try {
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (refreshed.session?.access_token) {
          accessToken = refreshed.session.access_token;
          continue;
        }
      } catch {
        // Fall through to normal error handling
      }
    }

    let rawText = '';
    try {
      rawText = await res.text();
    } catch {
      rawText = '';
    }

    let parsed: unknown = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = rawText;
      }
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        ms,
        data: null,
        error: extractErrorMessage(parsed, res.status),
      };
    }

    return {
      ok: true,
      status: res.status,
      ms,
      data: parsed as T,
      error: null,
    };
  }

  return {
    ok: false,
    status: 401,
    ms: 0,
    data: null,
    error: 'Authentication session expired. Please sign in again.',
  };
}

export async function fetchMe(accessTokenOverride?: string): Promise<EdgeResponse<MeResponse>> {
  return callEdgeFunction<MeResponse>('me', {
    method: 'GET',
    accessTokenOverride,
  });
}
