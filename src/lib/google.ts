import type { PracticeBook, WorkbookData } from "../types";
import { parseWorkbook, WorkbookError } from "./workbook";

const config = {
  clientId: import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim(),
  apiKey: import.meta.env.VITE_GOOGLE_API_KEY?.trim(),
  appId: import.meta.env.VITE_GOOGLE_APP_ID?.trim(),
};
export const googleConfigured = Boolean(
  config.clientId && config.apiKey && config.appId,
);
export const templateUrl: string | undefined =
  import.meta.env.VITE_GOOGLE_TEMPLATE_URL?.trim();
const scope = "https://www.googleapis.com/auth/drive.file";
let access: { token: string; expires: number } | null = null;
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
      new Error("此版本尚未配置 Google 授权，请先使用 Excel 文件导入"),
    );
  if (!preparation)
    preparation = (async () => {
      await Promise.all([
        loadScript("https://accounts.google.com/gsi/client"),
        loadScript("https://apis.google.com/js/api.js"),
      ]);
      await new Promise<void>((resolve, reject) =>
        gapi.load("picker", {
          callback: resolve,
          onerror: () => reject(new Error("Google 文件选择器加载失败")),
          timeout: 15000,
          ontimeout: () => reject(new Error("Google 文件选择器加载超时")),
        }),
      );
    })().catch((e) => {
      preparation = null;
      throw e;
    });
  return preparation;
}

function authorize(): Promise<void> {
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: config.clientId!,
      scope,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error("授权未完成，请重新连接 Google"));
          return;
        }
        if (!google.accounts.oauth2.hasGrantedAllScopes(response, scope)) {
          reject(new Error("尚未允许访问所选文件，请重新授权"));
          return;
        }
        access = {
          token: response.access_token,
          expires:
            Date.now() + Math.max(0, Number(response.expires_in) - 60) * 1000,
        };
        resolve();
      },
      error_callback: () =>
        reject(new Error("授权窗口已关闭或被拦截，请允许弹出窗口后重试")),
    });
    client.requestAccessToken({ prompt: "select_account" });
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
  await authorize();
  const file = await selectFile();
  return readGoogleSheet(file.id, signal);
}
export function disconnectGoogle() {
  if (access) {
    const token = access.token;
    access = null;
    if (typeof google !== "undefined")
      google.accounts.oauth2.revoke(token, () => {});
  }
}
