# Kotoba Loop

Practice a Japanese conversation in your browser. Write both sides of a dialogue, listen to the other person's lines, and answer aloud when playback pauses. The app adds furigana above kanji and uses a Japanese voice installed on your device.

**React · TypeScript · Vite · IndexedDB · Google Drive API**

## Keeping drafts safe when a connection drops

The editor saves drafts in IndexedDB before uploading them to Google Drive. Separate indicators tell you whether a change is saved on this device and whether it has reached Drive. If you edit the same conversation on two devices, the app preserves both versions until you choose one.

- [Sync controller](src/lib/library-controller.ts) groups rapid edits and keeps drafts available after a failed sync.
- [Drive storage](src/lib/drive-library.ts) versions dialogue text and practice progress separately.
- [Conflict and retry tests](src/lib/library-controller.test.ts#L322-L390) cover a lost upload response, edits during an upload, and two devices editing at once.

## Try it locally

Use Node.js 22.12 or later.

```sh
npm ci
npm run dev
```

Open the local URL, enter a few lines, and reload the page. Your draft should still be there without signing in. Run `npm test` to check the sync behavior.

For optional Drive sync, enable the Google Drive API, register the local origin with your OAuth client, and copy [.env.example](.env.example) to `.env.local`. Set `VITE_GOOGLE_CLIENT_ID` to the public client ID and restart the dev server. Keep client secrets and access tokens out of the file.

<details>
<summary>日本語で読む</summary>

**Kotoba Loop（ことばループ）v0.4**

自分で用意した日本語の会話を、ブラウザで聞いて答える練習アプリです。漢字にふりがなを付け、相手の台詞の後で再生を止めます。自分のペースで答えてから、次の台詞に進めます。

**React / TypeScript / Vite / IndexedDB / Google Drive API**

## 通信が途切れたときに、入力した文章をどう守るか

編集内容を先に IndexedDB に保存し、Google Drive への同期とは別に状態を表示します。二つの端末で同じ会話を更新した場合は、両方の版を残し、利用者が採用する内容を選べるようにしました。

- [編集と同期の制御](src/lib/library-controller.ts) — 連続入力をまとめて送信し、同期に失敗しても下書きを保持します。
- [Google Drive への保存](src/lib/drive-library.ts) — 会話と練習の進捗を別々に管理します。
- [同期テスト](src/lib/library-controller.test.ts#L322-L390) — アップロード後の応答が届かなかった場合や、送信中に文章を書き足した場合を検証します。

## ローカルで試す

Node.js 22.12 以上で、次のコマンドを実行します。

```sh
npm ci
npm run dev
```

ブラウザで練習文を入力し、ページを再読み込みすると、ログインせずに端末内の保存を確認できます。同期を試す場合は [.env.example](.env.example) を参考にご自身の Google OAuth クライアント ID を設定してください。テストは `npm test` で実行できます。

</details>

<details>
<summary>中文说明</summary>

用自己准备好的日语对话练习听力和回答。直接在 APP 内编辑普通日语，自动显示平假名；轮到自己时停下来，点击“我答完了”继续。

React + TypeScript + Vite 浏览器版，采用**本地缓存＋各自用户的 Google Drive JSON**。不设运营方题库数据库，不需要用户准备或选择 Google Sheet。当前仅在本机运行，尚未公开发布。

## 本机运行

在这台 Mac 上双击项目里的 `启动练习.command`，或者在 VS Code 选择“终端 → 运行任务 → Kotoba Loop: dev”。保留终端，按 `Control+C` 停止。重复启动会打开已运行的页面。`.env.local` 是配置文件，不是运行入口；VS Code 的“Run Code”和“Go Live”不适用于这个项目。

其他电脑使用 Node.js 22.12+（推荐24），在项目目录运行：

```sh
npm ci
npm run dev
```

打开终端显示的网址，默认 `http://127.0.0.1:5173/`。启动脚本也支持本机忽略目录 `.local/node/bin/node`，没有修改系统 Node。

```sh
npm test
npm run build
npm run preview
```

## 开始练习

1. 在“设置”中点击“使用 Google 登录”：APP 自动查找或创建该用户 Drive 中的私人 `Kotoba Loop` 文件夹、练习册、设置和复习进度。不弹出选表器。
2. 在“我的练习资料”填写练习册、场景、对方台词和自己的回答。平假名自动生成；特殊姓名或地名可在独立字段校正读音。
3. 点击“开始练习”，选择汉字＋平假名、纯平假名或原文。听对方说，再开口回答；支持语速、重听、自评和复习标记。
4. 日常页面只显示简短保存状态；设置默认只显示账号和简短保存状态；手动同步、同步时间、备份导入导出、退出清理和说明放在默认折叠的“更多选项”。有保存失败或版本冲突时，页面会提示到设置处理。可先不登录，在本机编辑；登录后由用户明确选择是否复制未登录草稿到账号。

释义可选中文、英语、越南语等语言，UTF-8 JSON 保留各语言文字与 emoji；自动注音和朗读针对日语。

## 保存与同步

- 修改先保存到当前浏览器的 IndexedDB，事务完成才显示“本机已保存”。设置、正文、每册复习进度分别保存，按 Google 账号隔离。
- 停止输入5秒后安排自动同步，自动请求间隔至少30秒；“立即同步”可立即执行。只有服务端确认后才显示云端已同步，并显示上次同步时间。
- 断网或授权过期时保留草稿。在当前标签页的 Google 短期授权有效时，刷新会自动核对账号并恢复云盘连接；过期或会话丢失时显示“继续连接 Google”，优先使用已记住的账号。网页关闭后不保证后台上传。
- 每册正文、每册进度、设置使用独立 JSON 版本文件；`index.json` 是可重建目录。多个设备同时修改会保存为分支，提示选择本机或云端版本，不用最后一次写入强行覆盖。
- 通常保留3个版本，未解决冲突的分支不清理。历史恢复会创建新版本。移入 APP 回收站30天内可恢复；用户确认清理到期内容后移入 Drive 回收站，不永久删除。
- 每册最多5000句、5MiB正文；大量内容拆成多个练习册，只下载当前选择册的正文。离线仅能使用本机已经缓存的内容，词典首次加载约17MB；这不是完整离线 PWA。
- 可导出当前或全部练习册及复习进度为 JSON；导入前预览，选择新建副本或合并到当前册，重新生成ID并对应复习记录。不支持的协议版本、损坏文件、账号切换或存储失败会停止相关操作。
- 清理浏览器会删除本机缓存。退出可保留本机副本；清除副本前须同步，或导出并确认备份已保存。云端资料不放在开发者的 Drive。

原有 Excel / Google Sheet 仅作为“导入、备份与账号管理”中的可选旧资料导入。只读取，不修改源表；日常使用无需填写表格格式。

## 读音、朗读与费用

自动注音采用开源 Kuromoji/IPADIC，在浏览器 Web Worker 中处理，词典随本站提供，不把日语发送到收费转换服务。自动读音可能误判姓名、地名和多音词，允许手动校正；未知词保留原文并提示。许可见 `public/third-party-notices.txt`。

朗读使用浏览器 Web Speech API，仅选择标记为 `localService` 的本机日语音色；缺少音色时提示安装系统日语语音，不自动改用在线音色。不同设备需实际试听。

没有接入付费AI、转写、评分或云TTS服务，也没有新增SDK。Drive使用用户自己的存储额度；API配额、Google账号容量、静态网站托管和域名成本以各服务条款为准，不能承诺无限量永久免费。应用不需要自建业务数据库。

## 可选：旧表格导入格式

协议版本是 `2`，与应用版本分别编号。第一行必须是表头，列顺序可以调换，选填列仍需保留表头。忽略全空行和未知列，不使用行号作为台词标识。

| 工作表      | 固定表头                                                                      |
| ----------- | ----------------------------------------------------------------------------- |
| `Config`    | `key`, `value`                                                                |
| `Dialogues` | `dialogue_id`, `title`, `tags`, `enabled`                                     |
| `Turns`     | `turn_id`, `dialogue_id`, `turn_order`, `role`, `text_ruby`, `translation_zh` |

`Config` 必须包含 `schema_version = 2`、`default_language = ja-JP`。

`Dialogues` 每行是一段对话，`dialogue_id` 唯一且不含空格。`tags` 用英文逗号分隔。`enabled` 接受 `TRUE`、`FALSE` 或布尔值，空白为启用。

`Turns` 每行一句台词。`turn_id` 在表内唯一；`dialogue_id` 关联已有场景；`turn_order` 为同一场景内唯一的正整数。`role` 为 `partner`（对方，由APP朗读）或 `user`（自己，等待开口回答）。每个启用场景至少有双方各一句台词。台词按数值顺序排列，不按实际行位置。

`text_ruby` 列直接填写普通日语，例如：

```text
よろしくお願い
開発の経験があります。
```

APP 自动生成 `よろしくおねがい`、`かいはつのけいけんがあります。`，并用于注音显示与朗读。现有表头、协议版本和旧模板继续兼容，无需每个汉字手动填写读音。

自动分析不能保证姓名、地名和多音词的读法完全正确。未识别的汉字会保留原文并提示；需要时可以选填校正，手动读音优先。例如：

```text
{開発|かいはつ}の{経験|けいけん}があります。
```

左右内容都不能为空，读音使用平假名、长音符或空格。大括号和竖线为保留符号，不允许嵌套。已有的手动注音无需删除。

第一版限5MB的Excel文件、100条配置、1000个场景、5000条台词。较大的练习资料请拆成多个练习册。

## Google 应用配置

部署者需要自己的 Google Cloud Web OAuth 客户端。普通用户仅登录，不需要创建 Cloud 项目、API key或整理文件。

1. 启用 Google Drive API，配置外部 OAuth 应用及测试用户。
2. Web 客户端的授权 JavaScript 来源填写实际地址。`http://127.0.0.1:5173` 与 `http://localhost:5173` 为不同来源，分别配置。
3. 复制 `.env.example` 为 `.env.local`，填写公开的 `VITE_GOOGLE_CLIENT_ID`，重启开发服务器。**不要填写 client secret、访问令牌等秘密。**
4. 可选旧 Google Sheet 导入还需要 Sheets API、Picker API，以及同项目的受限浏览器 key 和项目编号（`VITE_GOOGLE_API_KEY`、`VITE_GOOGLE_APP_ID`）。这些不参与新的 Drive JSON 主流程。

仅使用原有 `drive.file` 范围，读写APP创建或用户明确选择的文件，不请求整个Drive。新主流程不增加授权范围。Bearer令牌在内存中按会话捕获，并在当前标签页的 sessionStorage 保留短期副本以恢复刷新；绑定客户端ID、drive.file范围、账号和原始到期时间，最多保留约一小时并预留60秒失效余量，不延长Google有效期。退出、过期或Google拒绝授权时清理。恢复时先用Drive about核对账号，再访问练习文件；没有有效会话时不在后台弹授权窗口。切换账号取消旧请求，禁止旧响应串号；令牌不写入 IndexedDB、localStorage、练习JSON或日志。不保存Google密码或refresh token；浏览器禁用会话存储时退回本机资料及手动续接。

本机已配置开发测试应用，`.env.local` 不提交。正式发布还需要HTTPS域名、隐私说明、联系渠道，以及Google要求的品牌或应用验证。目前测试用户范围仍由原项目配置决定。

官方参考：[浏览器OAuth](https://developers.google.com/identity/oauth2/web/guides/use-token-model)、[Drive按文件权限](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)、[Drive上传](https://developers.google.com/workspace/drive/api/guides/manage-uploads)。

## 模块结构与验证

```text
src/lib/library-model.ts        资料协议、校验、版本图、练习适配
src/lib/library-storage.ts      IndexedDB事务
src/lib/library-controller.ts   本机优先保存、同步、冲突、恢复与账号切换
src/lib/drive-library.ts        Drive目录、JSON不可变版本、历史清理
src/lib/google.ts               OAuth、会话隔离的Drive请求、可选旧表格读取
src/hooks/useLibrary.ts         React状态订阅、重连、页面离开提示
src/components/LibraryPanel.tsx  APP内编辑、备份、同步与冲突界面
src/lib/japanese*.ts            自动注音、词典和缓存
src/hooks/useSpeech.ts          本机日语朗读
src/App.tsx                    页面与听答流程
```

单元测试覆盖真实日语词典、旧格式兼容、UTF-8和容量限制、响应丢失后的幂等重试、上传期间继续输入、并发分支、离线冲突、账号隔离、授权过期、存储失败、历史恢复和Drive上传协议。模拟云端测试不替代真实多账号及手机设备验收；实施记录见 `docs/implementation.md`。

生产构建输出到 `dist/`。公开部署、真实iPhone/Android音色与长时间弱网测试仍需发布前验收。

</details>
