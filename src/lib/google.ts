import type { PracticeBook, WorkbookData } from "../types";
import { parseWorkbook, WorkbookError } from "./workbook";
import type { Account } from "./library-model";
import { DRIVE_SCOPE, googleSessionStore } from "./google-session";

const config = {
  clientId: import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim(),
  apiKey: import.meta.env.VITE_GOOGLE_API_KEY?.trim(),
  appId: import.meta.env.VITE_GOOGLE_APP_ID?.trim(),
};
export const googleConfigured = Boolean(config.clientId);
export const templateUrl: string | undefined =
  import.meta.env.VITE_GOOGLE_TEMPLATE_URL?.trim();
const scope = DRIVE_SCOPE;
type Access = { token: string; expires: number };
let access: Access | null = null;
let authGeneration = 0;
const scripts = new Map<string, Promise<void>>();

function loadScript(url: string): Promise<void> {
  if (scripts.has(url)) return scripts.get(url)!;
  const promise = new Promise<void>((resolve, reject) => {
    const element = document.createElement("script");
    const timeout = window.setTimeout(() => {
      element.remove();
      scripts.delete(url);
      reject(new Error("Google 服务加载超时，请检查网络后重试"));
    }, 20000);
    element.async = true;
    element.src = url;
    element.onload = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    element.onerror = () => {
      window.clearTimeout(timeout);
      element.remove();
      scripts.delete(url);
      reject(new Error("无法加载 Google 服务，请检查网络或浏览器拦截设置"));
    };
    document.head.append(element);
  });
  scripts.set(url, promise);
  return promise;
}
let preparation: Promise<void> | null = null;
export function prepareGoogle(): Promise<void> {
  if (!googleConfigured)
    return Promise.reject(
      new Error("此版本尚未配置 Google 连接。你可以先在APP内编辑并保存本机。"),
    );
  if (!preparation)
    preparation = (async () => {
      await loadScript("https://accounts.google.com/gsi/client");
    })().catch((e) => {
      preparation = null;
      throw e;
    });
  return preparation;
}

function authorize(loginHint?: string): Promise<Access> {
  const generation = ++authGeneration;
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: config.clientId!,
      scope,
      ...(loginHint ? { login_hint: loginHint } : {}),
      callback: (response) => {
        if (generation !== authGeneration) {
          reject(new Error("Google 连接已取消"));
          return;
        }
        if (response.error || !response.access_token) {
          reject(new Error("授权未完成，请重新连接 Google"));
          return;
        }
        if (!google.accounts.oauth2.hasGrantedAllScopes(response, scope)) {
          reject(new Error("尚未允许访问所选文件，请重新授权"));
          return;
        }
        const lifetime = Number(response.expires_in);
        if (!Number.isFinite(lifetime) || lifetime <= 60) {
          reject(new Error("Google授权有效期不足，请重新连接。"));
          return;
        }
        access = {
          token: response.access_token,
          expires: Date.now() + (Math.min(3600, lifetime) - 60) * 1000,
        };
        resolve(access);
      },
      error_callback: () =>
        reject(new Error("授权窗口已关闭或被拦截，请允许弹出窗口后重试")),
    });
    client.requestAccessToken({ prompt: loginHint ? "" : "select_account" });
  });
}
function selectFile(): Promise<{ id: string; name: string }> {
  return new Promise((resolve, reject) => {
    const picker = new google.picker.PickerBuilder()
      .setAppId(config.appId!)
      .setDeveloperKey(config.apiKey!)
      .setOAuthToken(access!.token)
      .setOrigin(window.location.origin)
      .setTitle("选择你的 Kotoba Loop 练习表")
      .addView(
        new google.picker.DocsView(
          google.picker.ViewId.SPREADSHEETS,
        ).setMimeTypes("application/vnd.google-apps.spreadsheet"),
      )
      .setCallback((data) => {
        if (data.action === google.picker.Action.CANCEL)
          reject(new Error("已取消选择，未读取任何表格"));
        if (data.action === google.picker.Action.PICKED) {
          const doc = data.docs?.[0];
          if (doc?.id) resolve({ id: doc.id, name: doc.name ?? "我的练习表" });
          else reject(new Error("未取得有效的 Google Sheet"));
        }
      })
      .build();
    picker.setVisible(true);
  });
}

async function googleGet<T>(url: string, signal?: AbortSignal): Promise<T> {
  if (!access || Date.now() >= access.expires) {
    access = null;
    throw new Error("Google 授权已过期，请重新连接；资料没有被修改");
  }
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${access.token}` },
    signal,
  });
  if (response.status === 401) {
    access = null;
    throw new Error("Google 授权已失效，请重新连接");
  }
  if (response.status === 403)
    throw new Error(
      "无法访问此表格，请重新通过文件选择器授权，并检查表格权限及API配置",
    );
  if (response.status === 404) throw new Error("表格不存在或你没有访问权限");
  if (response.status === 429)
    throw new Error("Google 请求次数达到限制，请稍后再刷新");
  if (!response.ok) throw new Error("Google 表格读取失败，请稍后重试");
  const body = await response.text();
  if (body.length > 5 * 1024 * 1024)
    throw new Error("表格内容过大，请拆分练习册后再导入");
  return JSON.parse(body) as T;
}
export async function readGoogleSheet(
  id: string,
  signal?: AbortSignal,
): Promise<PracticeBook> {
  if (!/^[\w-]{10,200}$/.test(id)) throw new Error("Google Sheet ID 无效");
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}`;
  const meta = await googleGet<{
    properties: { title: string };
    sheets: { properties: { title: string } }[];
  }>(`${base}?fields=properties(title),sheets(properties(title))`, signal);
  const names = ["Config", "Dialogues", "Turns"] as const;
  for (const name of names)
    if (!meta.sheets.some((s) => s.properties.title === name))
      throw new WorkbookError([`缺少 ${name} 工作表，请按模板整理后再连接`]);
  const query = new URLSearchParams({ valueRenderOption: "UNFORMATTED_VALUE" });
  names.forEach((name) => query.append("ranges", `'${name}'`));
  const result = await googleGet<{
    valueRanges: { values?: WorkbookData["Config"] }[];
  }>(`${base}/values:batchGet?${query}`, signal);
  const data = Object.fromEntries(
    names.map((name, i) => [name, result.valueRanges[i]?.values ?? []]),
  ) as WorkbookData;
  if (
    data.Config.length > 101 ||
    data.Dialogues.length > 1001 ||
    data.Turns.length > 5001
  )
    throw new WorkbookError([
      "第一版支持最多100条配置、1000个场景和5000条台词，请拆分练习册",
    ]);
  return parseWorkbook(data, {
    kind: "google",
    id,
    name: meta.properties.title,
  });
}
export async function connectGoogle(
  signal?: AbortSignal,
): Promise<PracticeBook> {
  await prepareGoogle();
  if (!access || Date.now() >= access.expires) await authorize();
  if (!config.apiKey || !config.appId)
    throw new Error("旧表格导入未配置文件选择器，请改为下载Excel再导入。");
  await loadScript("https://apis.google.com/js/api.js");
  await new Promise<void>((resolve, reject) =>
    gapi.load("picker", {
      callback: resolve,
      onerror: () => reject(new Error("旧表格选择器加载失败")),
      timeout: 15000,
      ontimeout: () => reject(new Error("旧表格选择器加载超时")),
    }),
  );
  const file = await selectFile();
  return readGoogleSheet(file.id, signal);
}
export function disconnectGoogle(forgetSession = true) {
  authGeneration++;
  access = null;
  if (forgetSession) googleSessionStore().clear();
}
export function hasRestorableGoogleSession(accountId: string) {
  return Boolean(
    config.clientId && googleSessionStore().read(config.clientId, accountId),
  );
}

export class DriveError extends Error {
  constructor(
    message: string,
    public code:
      "auth" | "quota" | "network" | "permission" | "storage" | "missing",
  ) {
    super(message);
  }
}
export type GoogleTransport = {
  request(url: string, init?: RequestInit): Promise<Response>;
};
export async function connectDriveAccount(
  signal?: AbortSignal,
  options: { restore?: boolean; account?: Account | null } = {},
): Promise<{ account: Account; transport: GoogleTransport }> {
  const store = googleSessionStore();
  const cached =
    options.account && config.clientId
      ? store.read(config.clientId, options.account.id)
      : null;
  if (options.restore && (!options.account || !cached))
    throw new DriveError(
      "Google 授权需要续接。本机资料仍保留，请点击继续连接。",
      "auth",
    );
  if (!cached) await prepareGoogle();
  if (signal?.aborted) throw new DOMException("连接已取消", "AbortError");
  const generation = authGeneration + (cached ? 0 : 1);
  const session = cached ?? (await authorize(options.account?.email));
  if (signal?.aborted) throw new DOMException("连接已取消", "AbortError");
  const invalidate = () => {
    store.clear(session.token);
    if (access?.token === session.token) access = null;
  };
  // Every connection closes over its own token. A late request from A cannot use B's token.
  const transport: GoogleTransport = {
    async request(url, init = {}) {
      if (signal?.aborted || init.signal?.aborted)
        throw new DOMException("请求已取消", "AbortError");
      if (Date.now() >= session.expires) {
        invalidate();
        throw new DriveError(
          "Google 授权已过期。本机修改仍保留，请重新连接。",
          "auth",
        );
      }
      if (new URL(url).origin !== "https://www.googleapis.com")
        throw new DriveError("已阻止无效的云端请求地址。", "permission");
      const controller = new AbortController();
      const cancel = () => controller.abort();
      signal?.addEventListener("abort", cancel, { once: true });
      init.signal?.addEventListener("abort", cancel, { once: true });
      const timeout = setTimeout(cancel, 25000);
      try {
        const response = await fetch(url, {
          ...init,
          headers: {
            ...Object.fromEntries(new Headers(init.headers).entries()),
            Authorization: `Bearer ${session.token}`,
          },
          signal: controller.signal,
          redirect: "error",
        });
        if (response.status === 401) {
          invalidate();
          throw new DriveError(
            "Google 授权已失效。本机修改仍保留，请重新连接。",
            "auth",
          );
        }
        if (!response.ok) {
          const detail = (await response.text()).slice(0, 8000);
          if (
            response.status === 429 ||
            /rateLimitExceeded|userRateLimitExceeded/.test(detail)
          )
            throw new DriveError(
              "Google 请求达到配额限制，修改已保留本机，请稍后同步。",
              "quota",
            );
          if (/storageQuotaExceeded/.test(detail))
            throw new DriveError(
              "Google Drive 空间不足，修改已保留本机，请清理云盘或导出备份。",
              "storage",
            );
          if (response.status === 403) {
            invalidate();
            throw new DriveError(
              "没有云端读写权限，请重新连接或检查Google配置。",
              "permission",
            );
          }
          if (response.status === 404)
            throw new DriveError(
              "云端文件已移动、删除或无法访问。本机内容不会被覆盖。",
              "missing",
            );
          throw new DriveError(
            "云端保存未完成，本机内容仍保留，请稍后重试。",
            "network",
          );
        }
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength > 6 * 1024 * 1024)
          throw new DriveError(
            "云端响应过大，已停止读取，未覆盖本机资料。",
            "permission",
          );
        return new Response(
          [204, 205, 304].includes(response.status) ? null : bytes,
          {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          },
        );
      } catch (error) {
        if (signal?.aborted || init.signal?.aborted)
          throw new DOMException("请求已取消", "AbortError");
        if (error instanceof DriveError) throw error;
        throw new DriveError(
          "网络连接中断或超时，本机修改仍保留，请稍后同步。",
          "network",
        );
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", cancel);
        init.signal?.removeEventListener("abort", cancel);
      }
    },
  };
  const response = await transport.request(
    "https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress,displayName)",
  );
  const body = (await response.json()) as {
    user?: {
      permissionId?: string;
      emailAddress?: string;
      displayName?: string;
    };
  };
  if (!body.user?.permissionId)
    throw new DriveError(
      "无法确认Google账号身份，未读取或创建练习资料。",
      "permission",
    );
  if (signal?.aborted || generation !== authGeneration)
    throw new DOMException("连接已取消", "AbortError");
  if (cached && body.user.permissionId !== cached.accountId) {
    invalidate();
    throw new DriveError(
      "Google账号与已记住的账号不一致，已停止自动连接。请重新选择账号。",
      "auth",
    );
  }
  access = session;
  if (config.clientId)
    store.write({
      version: 1,
      clientId: config.clientId,
      scope,
      accountId: body.user.permissionId,
      token: session.token,
      expires: session.expires,
    });
  return {
    account: {
      id: body.user.permissionId,
      email: body.user.emailAddress ?? "",
      name: body.user.displayName ?? "Google用户",
    },
    transport,
  };
}
