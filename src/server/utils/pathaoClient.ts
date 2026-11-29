import { getDb } from '../sqlite.js';
import { readCurrentEnv } from './steadfastConfig.js';

export interface PathaoEnvConfig {
  isSandbox: boolean;
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
  storeId: string;
}

export function getPathaoEnvConfig(): PathaoEnvConfig {
  const env = readCurrentEnv();
  const isSandbox = env.PATHAO_IS_SANDBOX === 'true';
  const baseUrl = (
    isSandbox
      ? env.PATHAO_SANDBOX_BASE_URL || 'https://courier-api-sandbox.pathao.com'
      : env.PATHAO_BASE_URL || 'https://api-hermes.pathao.com'
  ).replace(/\/+$/, '');

  return {
    isSandbox,
    baseUrl,
    clientId: String((isSandbox ? env.PATHAO_SANDBOX_CLIENT_ID : env.PATHAO_CLIENT_ID) || '').trim(),
    clientSecret: String((isSandbox ? env.PATHAO_SANDBOX_SECRET_KEY : env.PATHAO_SECRET_KEY) || '').trim(),
    username: String((isSandbox ? env.PATHAO_SANDBOX_USERNAME : env.PATHAO_USERNAME) || '').trim(),
    password: String((isSandbox ? env.PATHAO_SANDBOX_PASSWORD : env.PATHAO_PASSWORD) || '').trim(),
    storeId: String((isSandbox ? env.PATHAO_SANDBOX_STORE_ID : env.PATHAO_STORE_ID) || env.PATHAO_STORE_ID || '').trim(),
  };
}

/**
 * Issues a fresh Pathao OAuth access token using `.env` credentials and caches it in SQLite `pathao_credentials`.
 */
export async function issuePathaoToken() {
  const cfg = getPathaoEnvConfig();
  if (!cfg.clientId || !cfg.clientSecret || !cfg.username || !cfg.password) {
    throw new Error('Missing Pathao API credentials. Please save them first.');
  }

  const response = await fetch(`${cfg.baseUrl}/aladdin/api/v1/issue-token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      username: cfg.username,
      password: cfg.password,
      grant_type: 'password',
    }),
  });

  const data: any = await response.json();
  if (!response.ok || !data?.access_token) {
    throw new Error(data?.message || data?.error || 'Failed to authenticate with Pathao API');
  }

  const db = getDb();
  if (cfg.isSandbox) {
    db.prepare(
      'UPDATE pathao_credentials SET sandbox_access_token = ?, sandbox_refresh_token = ? WHERE id = 1'
    ).run(data.access_token, data.refresh_token || '');
  } else {
    db.prepare(
      'UPDATE pathao_credentials SET access_token = ?, refresh_token = ? WHERE id = 1'
    ).run(data.access_token, data.refresh_token || '');
  }

  return {
    ...cfg,
    accessToken: String(data.access_token),
    refreshToken: String(data.refresh_token || ''),
    data,
  };
}

async function getAccessToken(forceRefresh = false): Promise<{ cfg: PathaoEnvConfig; accessToken: string }> {
  const cfg = getPathaoEnvConfig();
  if (!forceRefresh) {
    const db = getDb();
    const creds = db.prepare('SELECT * FROM pathao_credentials WHERE id = 1').get() as any;
    const cached = creds ? (cfg.isSandbox ? creds.sandbox_access_token : creds.access_token) : null;
    if (cached) {
      return { cfg, accessToken: String(cached) };
    }
  }
  const issued = await issuePathaoToken();
  return { cfg, accessToken: issued.accessToken };
}

/**
 * Calls Pathao API with automatic token issuance and single retry on 401 Unauthorized.
 */
export async function pathaoRequest(endpointPath: string, init: RequestInit = {}) {
  let { cfg, accessToken } = await getAccessToken(false);

  const doFetch = async (token: string) => {
    const res = await fetch(`${cfg.baseUrl}${endpointPath}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(init.headers || {}),
      },
    });
    const data: any = await res.json();
    return { res, data };
  };

  let { res, data } = await doFetch(accessToken);

  if (res.status === 401 || String(data?.message || '').toLowerCase().includes('unauthorized')) {
    const refreshed = await getAccessToken(true);
    accessToken = refreshed.accessToken;
    ({ res, data } = await doFetch(accessToken));
  }

  if (!res.ok) {
    let fieldErrors = '';
    if (data?.errors && typeof data.errors === 'object' && !Array.isArray(data.errors)) {
      fieldErrors = Object.values(data.errors)
        .flat()
        .filter(Boolean)
        .map((m) => String(m))
        .join(' ');
    } else if (Array.isArray(data?.errors)) {
      fieldErrors = data.errors
        .map((e: any) => e?.message || String(e))
        .filter(Boolean)
        .join(' ');
    }
    throw new Error(
      fieldErrors || data?.message || data?.error?.description || 'Pathao API request failed'
    );
  }

  return data;
}
