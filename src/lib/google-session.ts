/** Short-lived, per-tab authorization. Never stored with practice data or in localStorage. */
export type GoogleSession = {
  version: 1;
  clientId: string;
  scope: string;
  accountId: string;
  token: string;
  expires: number;
};
const KEY = "kotoba-loop-google-session-v1";
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
type SessionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export class GoogleSessionStore {
  constructor(
    private storage: SessionStorage | null,
    private now = () => Date.now(),
  ) {}
  read(clientId: string, accountId?: string): GoogleSession | null {
    try {
      const raw = this.storage?.getItem(KEY);
      if (!raw) return null;
      const s = JSON.parse(raw) as GoogleSession;
      if (
        !s ||
        s.version !== 1 ||
        s.clientId !== clientId ||
        s.scope !== DRIVE_SCOPE ||
        typeof s.accountId !== "string" ||
        !/^[\w-]{1,160}$/.test(s.accountId) ||
        (accountId !== undefined && s.accountId !== accountId) ||
        typeof s.token !== "string" ||
        !s.token.length ||
        s.token.length > 16384 ||
        !Number.isFinite(s.expires) ||
        s.expires <= this.now() ||
        s.expires > this.now() + 3600000
      ) {
        this.clear();
        return null;
      }
      return s;
    } catch {
      this.clear();
      return null;
    }
  }
  write(session: GoogleSession) {
    try {
      this.storage?.setItem(KEY, JSON.stringify(session));
    } catch {
      /* Memory-only authorization still works when session storage is blocked. */
    }
  }
  clear(token?: string) {
    try {
      if (token !== undefined) {
        const raw = this.storage?.getItem(KEY);
        if (!raw || JSON.parse(raw)?.token !== token) return;
      }
      this.storage?.removeItem(KEY);
    } catch {
      /* Storage can be unavailable in restricted browsing modes. */
    }
  }
}
export function googleSessionStore() {
  let storage: Storage | null = null;
  try {
    if (typeof window !== "undefined") storage = window.sessionStorage;
  } catch {
    /* No persistent session available. */
  }
  return new GoogleSessionStore(storage);
}
