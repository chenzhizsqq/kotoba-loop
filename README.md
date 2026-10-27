# Kotoba Loop（ことばループ）

用自己准备好的日语对话练习听力和回答。直接输入普通日语，APP 自动在汉字上方补上平假名；轮到自己时停下来，点击“我答完了”继续。

第一版使用 React、TypeScript 和 Vite。资料来自用户自己的 Google Sheet，或者从 Google Sheet 下载的 Excel 文件。应用不设运营方的题库数据库。

## 本机运行

在这台 Mac 上，可以双击项目目录里的 `启动练习.command`。也可以在 VS Code 菜单选择“终端 → 运行任务 → Kotoba Loop: dev”。启动后保留终端，浏览器会打开练习页面；按 `Control+C` 停止。重复启动会打开已运行的页面。

VS Code 右上角的“Run Code”和底部“Go Live”不适用于这个项目。`.env.local` 是配置文件；查看服务状态请切换到底部“终端”，Java 扩展的“输出”与这个应用无关。

启动脚本优先使用本机可选的 `.local/node/bin/node`，否则使用终端中的 Node.js。本机运行时路径不提交到 GitHub，项目可以在其他电脑使用标准 Node.js 环境启动。

需要 Node.js 22.12+，推荐 Node.js 24。使用 VS Code 打开项目目录，在终端运行：

```sh
npm ci
npm run dev
```

打开终端显示的网址，默认是 `http://127.0.0.1:5173/`。

```sh
npm test       # 注音、模板校验和数据隔离测试
npm run build # TypeScript 检查及生产构建
npm run preview
```

## 目前可以使用

- 三段虚构示例：自我介绍、项目经历、团队沟通。
- 预备台词和听答练习两种模式。
- 自动生成汉字读音，可切换汉字＋平假名、只看平假名和只看原文。
- 独立的“日语自动注音”页面，粘贴日语即可转换和复制平假名。
- 原文揭示、隐藏回答、中文释义。
- 设备日语朗读、语速选择、暂停、重听、上一句。
- 回答后手动继续，练习完成后标记掌握或需再练。
- `.xlsx` 文件导入：按表头匹配，检查字段、唯一ID、顺序、关联和注音。
- 标准 Excel 模板下载、字段说明及示例。
- 本机复习标记、JSON记录导出。标记按练习来源隔离，文件按内容指纹区分。
- Google OAuth + Picker + Sheets 读取适配器；需要部署者完成下述Google应用配置后才启用。

当前没有录音、发音评分、AI对话或后台同步。没有接入任何按量付费的AI或语音合成服务。

自动注音使用随站点提供的 Kuromoji/IPADIC 词典，在浏览器的 Web Worker 中运行。首次使用会从本站加载约17MB词典；启动和构建时自动从 npm 依赖复制词典，无需额外API key或后台配置，不调用收费转换接口，也不把练习文字发送到外部转换服务。词典文件的浏览器缓存受浏览器策略影响，不代表完整离线应用。相关开源许可保存在 `public/third-party-notices.txt`。

## 用自己的资料练习

1. 在“我的练习资料”下载模板，或者使用自己的原生 Google Sheet 模板。
2. 在 Google Sheet 中编辑 `Config`、`Dialogues` 和 `Turns` 三个工作表。
3. 未配置Google直连时，选择“文件 → 下载 → Microsoft Excel（.xlsx）”，再在APP中导入。
4. 资料通过校验后，会替换示例练习册；校验失败时保留上一份可用资料并显示错误。

文件只在浏览器中解析，不会上传到运营方服务器。刷新或关闭网页后，需要重新导入文件。复习标记保存在当前浏览器，清理浏览器数据会删除标记；可下载JSON备份。目前JSON导出用于留存，还未提供恢复导入。

## 表格格式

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

## 启用 Google 直连

目前代码已实现连接流程，但仓库不包含任何Google应用凭据。未配置时，界面明确显示“Google直连尚未启用”，仍可使用示例和Excel导入。

1. 在自己的 Google Cloud 项目启用 Google Sheets API、Google Drive API、Google Picker API。
2. 配置OAuth应用和测试用户，创建“Web应用”客户端。开发环境的授权JavaScript来源填写实际地址，例如 `http://127.0.0.1:5173`。`localhost` 与 `127.0.0.1` 是不同来源，需要分别配置。
3. 创建用于Picker的浏览器API key，限制可用API和来源。Google当前文档要求Picker的key来源限制也包含 `https://docs.google.com/*`；具体以官方文档为准。
4. 从同一项目取得Web客户端ID、API key和项目编号，复制 `.env.example` 为 `.env.local`，填写 `VITE_GOOGLE_CLIENT_ID`、`VITE_GOOGLE_API_KEY`、`VITE_GOOGLE_APP_ID`，重启开发服务器。
5. 可选：`VITE_GOOGLE_TEMPLATE_URL` 填写供用户复制的模板网址。开发时可以使用私有模板，面向公众发布前需另行准备可复制的公开示例模板，不能链接个人练习资料。
6. 点击“连接Google Sheet”，在Google选择器选择一份符合格式的原生Google表格。

这些 `VITE_*` 配置会被打包到网页中，是公开应用标识，**不要填写OAuth client secret、私人访问令牌或其他服务密钥**。访问令牌只保存在内存中，通过Authorization头访问Google；不会写入localStorage或日志。授权到期或撤销时，需要重新连接。

使用 `drive.file` 按文件授权，不请求整个Drive或所有表格的访问权限。该scope本身包含编辑能力，但第一版适配器仅发送GET请求读取素材。只粘贴一个私有表链接不等于授权。切换连接时先清掉旧素材，未授权时使用虚构示例。

2026-10-27 已在本机测试环境完成单账号真实 OAuth 授权、Picker 选表、读取三个工作表及刷新验证。连接时会关闭应用自己的原生弹窗，让 Google Picker 正常接收输入；连接失败时重新打开说明与错误提示。凭据仅保存在本机忽略的 `.env.local`，其他部署仍须自行配置。双账户权限隔离、取消授权和授权过期还需进一步验证；当前仍是测试应用，尚未公开发布。

官方参考：[Google Picker](https://developers.google.com/workspace/drive/picker/guides/web-picker-sample)、[浏览器OAuth](https://developers.google.com/identity/oauth2/web/guides/use-token-model)、[Sheets范围读取](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchGet)。

## 模块结构

```text
src/data/workbook.json    示例数据的唯一来源
src/lib/ruby.ts          注音语法与显示/朗读文本
src/lib/japanese-engine.ts  自动读音与送假名对齐
src/lib/japanese.worker.ts  浏览器词典加载与后台分析
src/lib/japanese.ts      练习资料自动注音与缓存
src/lib/workbook.ts      Sheet格式校验与Excel导入
src/lib/google.ts        Google授权、Picker与只读访问
src/lib/reviews.ts       本机复习标记
src/hooks/useSpeech.ts   日语朗读与取消控制
src/components/          注音组件与图标
src/App.tsx              页面与听答流程
public/                  模板及站点图标
```

## 发布前还要完成

生产构建输出在 `dist/`，可以部署到支持静态网页的托管服务。当前仅本机预览，没有发布到公网。

公开使用Google授权前，需要自己的可验证域名、HTTPS、准确的主页、隐私说明和联系渠道，以及Google要求的品牌或应用验证。具体要求见[Google生产环境政策](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance)。

手机浏览器的日语音色、暂停和播放体验仍需用真实iPhone/Android试听。网页会优先选择设备本地日语语音；如果没有可用日语语音，会提示添加语音或更换设备，仍可看稿。浏览器或设备实现可能调用系统在线语音，不能保证所有音色都离线工作。

当前架构没有付费语音API调用；用户资料使用自己的Google表格。GoogleAPI配额和托管服务的免费额度以发布时的条款为准，不能承诺无限量永久免费。
