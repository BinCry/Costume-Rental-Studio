const studioApiBaseUrl = (
  (import.meta.env.VITE_API_URL as string | undefined) ??
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  ''
).replace(/\/$/, '');

const accessTokenKey = 'costume-rental.access-token';
let restoringStudioSession: Promise<boolean> | undefined;

export function hasStudioSession() {
  try {
    return Boolean(window.sessionStorage.getItem(accessTokenKey));
  } catch {
    return false;
  }
}

export function restoreStudioSession({ force = false } = {}) {
  if (!force && hasStudioSession()) return Promise.resolve(true);
  restoringStudioSession ??= (async () => {
    try {
      const response = await fetch(`${studioApiBaseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!response.ok) return false;
      const body = (await response.json()) as {
        success?: boolean;
        data?: { accessToken?: string };
      };
      const accessToken = body.success ? body.data?.accessToken : undefined;
      if (!accessToken) return false;
      window.sessionStorage.setItem(accessTokenKey, accessToken);
      window.dispatchEvent(new Event('api-session-changed'));
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    restoringStudioSession = undefined;
  });
  return restoringStudioSession;
}

export type StudioAccount = {
  signedIn: boolean;
  /** Staff accounts sign in here too, but orders and the cart belong to customers. */
  customer: boolean;
  displayName: string;
  cartUnits: number;
};

const guestCartKey = 'costume-rental.guest-cart.v1';

function countUnits(lines: unknown) {
  if (!Array.isArray(lines)) return 0;
  return lines.reduce((total: number, line: { quantity?: unknown } | null) => {
    const quantity = Number(line?.quantity);
    return Number.isFinite(quantity) ? total + quantity : total;
  }, 0);
}

function guestAccount(): StudioAccount {
  let cartUnits = 0;
  try {
    const stored = JSON.parse(window.localStorage.getItem(guestCartKey) ?? 'null') as {
      lines?: unknown;
    } | null;
    cartUnits = countUnits(stored?.lines);
  } catch {
    // An unreadable cart counts as empty, as it does on the main site.
  }
  return { signedIn: false, customer: true, displayName: '', cartUnits };
}

async function getStudioData<T>(path: string): Promise<{ status: number; data?: T }> {
  const response = await fetch(`${studioApiBaseUrl}${path}`, {
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${window.sessionStorage.getItem(accessTokenKey) ?? ''}`,
    },
  });
  if (!response.ok) return { status: response.status };
  return { status: response.status, data: ((await response.json()) as { data?: T }).data };
}

/** What the shared site header shows: who is signed in and how many costumes are in the cart. */
export async function loadStudioAccount(): Promise<StudioAccount> {
  if (!(await restoreStudioSession())) return guestAccount();
  type Identity = { displayName?: string; roles?: { actorGroup?: string }[] };
  try {
    let identity = await getStudioData<Identity>('/api/v1/auth/me');
    if (identity.status === 401) {
      // The stored token has expired; the refresh cookie may still be good.
      if (!(await restoreStudioSession({ force: true }))) return guestAccount();
      identity = await getStudioData<Identity>('/api/v1/auth/me');
    }
    const customer =
      !identity.data?.roles || identity.data.roles.some((role) => role.actorGroup === 'CUSTOMER');
    const cart = customer
      ? await getStudioData<{ items?: unknown }>('/api/v1/cart').catch(() => undefined)
      : undefined;
    return {
      signedIn: true,
      customer,
      displayName: identity.data?.displayName || 'Tài khoản',
      cartUnits: countUnits(cart?.data?.items),
    };
  } catch {
    return { signedIn: true, customer: true, displayName: 'Tài khoản', cartUnits: 0 };
  }
}

export async function logoutStudioSession() {
  const headers = new Headers({ Accept: 'application/json' });
  try {
    const accessToken = window.sessionStorage.getItem(accessTokenKey);
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  } catch {
    // The refresh cookie can still revoke the session when sessionStorage is unavailable.
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  try {
    await fetch(`${studioApiBaseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeout);
    try {
      window.sessionStorage.removeItem(accessTokenKey);
    } finally {
      window.dispatchEvent(new Event('api-session-changed'));
    }
  }
}
