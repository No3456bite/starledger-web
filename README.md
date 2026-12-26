# StarLedger Web

一个本地优先的个人账单 Web App，面向手机与桌面浏览器使用。核心记账无需后端；可选的坚果云备份需要自行部署 Cloudflare Worker 中转。

> **这是一个全 Codex 开发项目。** 从需求拆解、产品与交互设计、UI 实现、功能开发、Safari 兼容性修复，到自动化校验和文档维护，均由 OpenAI Codex 在用户的方向指导与实际验收下完成。StarLedger 是独立项目，并非 OpenAI 官方产品。

**在线体验：<https://no3456bite.github.io/starledger-web/> · <https://starledger-web-dhp.pages.dev/>**

## Cloudflare Pages 备用网址

Cloudflare Pages 与 GitHub Pages 可以从同一 `main` 分支各自自动发布网页代码。首次创建 Pages 项目时，在 Cloudflare 控制台选择 **Workers & Pages → 创建应用 → Pages → 连接 Git 仓库**，授权并选择 `No3456bite/starledger-web`，设置如下：

| 设置 | 填写内容 |
| --- | --- |
| 生产分支 | `main` |
| 框架预设 | `None` / 无 |
| 根目录 | 仓库根目录（默认） |
| 构建命令 | `node scripts/build-site.mjs` |
| 构建输出目录 | `dist` |

`dist` 由构建脚本生成，包含正式 paper 渲染器、字体、离线缓存和历史恢复资源；不发布项目根目录的交接文档、测试或 Worker 源码。Cloudflare Pages 项目与已有的 `starledger-webdav-relay` Worker 是两个独立项目；这里不要选“创建 Worker”，也不要在 Pages 项目填写坚果云密码或同步令牌。以后 `main` 更新时两站会分别发布，时间可能短暂不同；GitHub 故障期间 Cloudflare 已发布的网页仍可访问，但新版本可能要等代码源恢复才能发布。

新网址的浏览器存储与 GitHub Pages 分开。**先在旧网址导出完整 ZIP，确认备份可读，再在新网址恢复；不要仅凭新站首页正常就清除旧站数据。**现有 Worker 已允许 `https://starledger-web-dhp.pages.dev`；确认 Worker 的 Production 部署更新后，在新网址的设置页重新填写原 Worker 地址及同步令牌，测试连接并读取云端备份。若以后换成自定义域名，可在 Worker 的 Production `Settings → Runtime variables and secrets` 添加普通变量 `PAGES_ORIGIN`，值为该域名的 HTTPS 来源（不含路径）。Worker 同时保留旧 GitHub Pages 来源。不要把令牌发到聊天或提交进仓库。

## 主要功能

### 记账与整理

- 记录支出、收入、转账和借贷，支持分类、小类、账户、账本、商家、备注与标签。
- 支持多币种、账单日期参考汇率和手动汇率，人民币统计与原币金额各自保留。
- 支持账单编辑、删除、批量选择与批量修改。
- 账本名称、图标（包括 Emoji）和排序均可调整。

### 账户与资产

- 管理储值／现金、信用卡和借贷关系账户。
- 每个账户可设置主币种，例如美元账户直接以美元记录和显示余额。记一笔选中该账户时默认使用其主币种；余额校准也按主币种进行。
- 外币账户可设置兑人民币参考汇率，用于净资产汇总和未单独填写汇率的账单折算。修改账户主币种时须重新校准；不同币种的旧账单不会直接相加。
- 支持账户分组、组内排序、隐藏账户以及是否计入净资产。
- 账户页可收起余额为零的账户；待校准账户仍保持可见，收起状态只保存在当前设备。
- 通过余额校准生成可追溯的“余额调整”，计算资产、负债和净资产。

### 统计与查账

- 首页展示净资产、月度收支、预算和最近账单，概览指标可配置。
- 剩余预算按“每月预算 − 计入预算的支出”计算。所有收入均不影响预算；关联仅用于一起查看账单，关联组内的支出与普通支出一样默认计入预算。记一笔可点按“计入预算”切换该笔支出；旧收入的退款角色或预算冲减标记不再改变预算。支出的开关保存在既有 CSV `extras` 列，旧账单无需迁移。
- 月／年页面提供每日收支日历、年度趋势、分类柱图与环图。
- 查账支持关键词、日期范围、账本、类型、币种、账户、分类、小类和标签筛选。
- 筛选分组可调整顺序，搜索结果可继续进入批量处理。

### 本地 OCR 文本解析

- `paper/domain/recognizer.js` 可解析常见中文支付账单的 OCR 文本，并生成待确认的结构化记账建议。
- 识别逻辑在浏览器本地运行，不上传截图文字，也不会绕过确认直接写入账本。
- 当前主要覆盖微信、支付宝、云闪付等常见账单文本；识别结果仍需人工核对。

### 多主账本与完整备份

- 同一浏览器内可保存并切换多个主账本。
- 桌面 Chrome／Edge 可通过 File System Access API 连接 StarLedger 工作区文件夹，显式读取核对并写回桌面增量。
- 可导出单个账本 CSV，也可导出包含所有本地主账本、配置、关联关系和备份摘要的完整 ZIP。摘要记录备份设备、时间、各主账本笔数及账本内容码。
- 可把 ZIP 手动存入 WebDAV 客户端或网盘同步的文件夹，再在另一台设备读取；也可以使用自行部署的 Cloudflare Worker，手动或自动备份、读取坚果云上的 ZIP。网页不直接连接 WebDAV 服务器。
- 导入前可查看备份内容，选择合并导入或覆盖恢复。已有本机数据时会先在当前浏览器建立一个恢复点；设置页可恢复导入前数据。
- 导入会检查 ZIP 文件结构、CRC、账单格式及摘要一致性；含内容码的 ZIP 还会重新计算并校验内容码。旧版无内容码或无摘要的完整 ZIP 仍可读取。

手动跨设备流程：在设备 A 的“设置 → 数据与备份”填写设备名称，点击“导出完整备份 ZIP”。浏览器会先把文件下载到本机；随后由你放进网盘或 WebDAV 同步文件夹。在设备 B 下载该 ZIP 后用“读取完整备份 ZIP”打开，检查设备、时间、账本和笔数，再选择合并或覆盖。两台设备有同名账本时，合并按账单 ID 和更新时间保留较新的账单；时间相同则以导入文件为准。同名账本的设置以导入文件为准，关联关系按更新时间选取。**完整 ZIP 只包含当前可见账单，不含删除标记；把旧 ZIP 与当前账本合并时，已删除账单可能重新出现。**需要让本机完全采用备份内容时，检查预览后选择“覆盖恢复”；合并后请核对笔数和关键账户余额。

账户改名或删除通过浏览器本地快照一起提交流水和账户配置。外部工作区显式写回前会核对目录内容并生成写前 ZIP；写入失败尝试回退外部文件，回退失败时使用写前 ZIP 恢复。外部文件无法跨文件原子提交，重要操作前仍请另行导出完整 ZIP，并在隔离浏览器中试读恢复。

### 可选：坚果云 + Cloudflare Worker 备份

这是一条额外的备份路径，不会更换 GitHub Pages 网站地址。远端固定保存一份 `StarLedger-backup.zip`；再次上传会覆盖它。开启自动备份后，网页用本机、云端及上次同步的内容码判断该上传、载入还是请你处理冲突；两端都有修改时不会自动合并。建议仍定期下载一份 ZIP 留在本机。百度网盘和 iCloud 不适用于这个坚果云专用的 WebDAV 中转程序。设置页的“图文帮助”包含注册和配置步骤。

1. 在坚果云新建 `StarLedger` 文件夹，并在坚果云的“安全选项”中创建第三方应用密码。不要使用坚果云登录密码，也不要把任何密码提交到 GitHub。
2. 在 Cloudflare 的 Workers 页面通过 GitHub 导入本仓库，使用根目录的 `wrangler.jsonc` 部署 Worker。它只部署 `cloudflare/worker.mjs`；现有网页继续由 GitHub Pages 提供。如果使用手动创建 Worker，也可将该文件内容作为 Worker 代码部署。
3. 在 Worker 的设置中添加以下四个加密 Secret，并重新部署：`DAV_FILE_URL` = `https://dav.jianguoyun.com/dav/StarLedger/StarLedger-backup.zip`；`DAV_USERNAME` = 坚果云账号邮箱；`DAV_PASSWORD` = 第 1 步的应用密码；`SYNC_TOKEN` = 自行生成的长随机令牌（建议至少 32 个随机字节）。**不要**把这些值写入仓库、公开环境变量或聊天消息。
4. 复制 Worker 提供的 `https://…workers.dev/` 地址。在每台设备的“设置 → 坚果云备份”分别填入该地址和相同的 `SYNC_TOKEN`，保存并点“测试连接”。连接地址与令牌只保存在该设备浏览器，不会放进备份 ZIP。
5. 设备 A 点“备份到坚果云”；设备 B 点“读取坚果云备份”。读取后仍会先展示 ZIP 摘要，再由你选择合并或覆盖；已有本机数据时会先建立本机恢复点。

可在连接保存后打开“自动备份”。网页用 SHA-256 计算账单、配置和关联关系的内容码；备份时间、设备名等导出时生成的信息不参与计算。新 ZIP 将完整内容码写在 `StarLedgerBackup.json` 中，本机保留上次同步的内容码。两端内容相同就直接建立同步基线；只有本机改变就上传，只有云端改变就先建立本机恢复点再载入，两端都改变才提示合并或覆盖。首次连接若两端内容不同且没有共同基线，也会请你确认。ETag 或最后修改时间只用于跳过未变化的 ZIP 下载；云端不提供这些信息时仍会下载 ZIP 比较内容码。账单、设置或关联发生本机保存后会更新本机内容码，等待至少 5 秒合并连续修改，且距离上次成功上传至少 5 分钟才再次上传。失败会保留待备份状态，并在 5 分钟后或下次打开网页时重试；关闭网页后不会后台运行。自动备份开关和同步基线只在当前浏览器保存，完整 ZIP 只含账本内容码。上传或下载约 1 MB ZIP 会使用手机当前的 Wi-Fi 或蜂窝流量。

“测试连接”会先确认 Worker 可达，再检查坚果云，并在按钮下方保留每一步结果。`401` 通常是星账本中填写的 `SYNC_TOKEN` 与 Worker Secret 不一致；`503` 表示 Worker 的四个 Secret 尚未配置齐全；`502` 且提示 WebDAV `401` 时，应核对坚果云邮箱和第三方应用密码。若第一步超时，检查 Worker 的 Production `workers.dev` 开关、完整 HTTPS 地址及网络；若第二步返回 `504`，则是 Worker 已连接、坚果云在 12 秒内未响应。

Worker 只允许星账本 GitHub Pages、当前 Cloudflare Pages 网址以及可选的 `PAGES_ORIGIN` 来源发起跨域浏览器请求，且所有操作都需要令牌；令牌是主要的访问保护，请妥善保管。坚果云应用密码仅留在 Worker Secret 中。跨设备首次设置仍需安全地自行传递 Worker 地址和令牌。Worker 或坚果云如返回错误，网页不会自动清除本机账本。上传前请留意：远端只有一份，旧版会被覆盖。

公开网站不会自动连接项目作者的 Worker。每个浏览器只有在自行填写 Worker 地址和令牌后才会使用它。当前 Worker 是**单人单备份**设计，不提供多用户账号隔离：不要把同一个令牌提供给其他用户；若其他人需要云备份，应各自部署 Worker 并配置自己的坚果云。未知请求即使未通过令牌验证，也可能消耗 Worker 请求额度；大量恶意请求可能导致免费额度耗尽或暂时不可用，但不会因此让攻击者读取账本。令牌泄露则可能导致远端 ZIP 被读取或覆盖，应立即轮换令牌及坚果云应用密码。

## 数据与隐私

StarLedger 采用 local-first 架构：

- 账单、配置与关联关系的可用副本保存在浏览器 IndexedDB 中。
- GitHub Pages 只托管静态 HTML、CSS 和 JavaScript，没有 StarLedger 业务后端，也不保存用户账本。
- OCR 文本解析在本地完成，不调用在线识别服务。
- 工作区文件夹和完整 ZIP 是跨设备迁移、外部保存和灾难恢复的主要方式。

浏览器数据仍可能在清除网站数据、无痕模式结束或系统回收存储时丢失。本机恢复点也保存在浏览器里，不能代替外部 ZIP。清除账本或浏览器数据前，请先导出完整 ZIP。单独的 CSV 只包含账单流水，不包含账户配置、排序、预算和关联关系。

## 技术实现

项目使用原生 Web 技术，正式页面加载 `paper/app.js`；生产静态资源由 `scripts/build-site.mjs` 生成。

| 层 | 实现 |
| --- | --- |
| 页面与样式 | 原生 HTML/CSS、响应式布局、深浅色主题、移动端底部导航 |
| 应用核心 | 原生 JavaScript，负责状态、记账、统计、筛选、导入导出与 IndexedDB |
| 本地存储 | 正式版 IndexedDB 快照与版本冲突检查；设备设置使用 localStorage |
| 工作区 | File System Access API；按账单 ID 与更新时间合并 CSV 来源 |
| OCR 解析 | 独立的确定性本地解析器，不访问网络、不直接写账本 |
| 完整备份 | 自有轻量 ZIP 容器实现，支持 stored 导出、stored/deflate 导入、CRC32 校验和 SHA-256 内容码 |
| 离线能力 | Service Worker 预缓存运行资源，支持安装为 PWA |
| 移动兼容 | 针对 iPhone Safari browser-tab、visualViewport、地址栏和浮层生命周期的兼容层 |
| 持续集成 | GitHub Actions 执行 JavaScript 语法、构建不变量、ZIP 编解码、内容码和自动备份决策测试，通过后部署 Pages |

主要文件职责：

- `paper/app.js`：正式渲染、导航、记账草稿及保存提交。
- `paper/domain/`：账单、CSV、关系、存储、迁移、ZIP、OCR、汇率、推荐与小组件计算。
- `paper/dialog-viewport.js` / `paper/workflows.css`：正式版 dialog 与键盘兼容。
- `paper/connections.js`：目录和云备份的核对、同步与交互。
- `paper/sw-template.txt` / `scripts/build-site.mjs`：离线缓存与生产构建。
- 根目录旧运行模块和 `legacy-ui.html` 用于历史恢复及兼容性测试，不是当前正式界面。

更详细的维护边界见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)。AI 或 coding agent 修改项目前必须先阅读 [AGENTS.md](./AGENTS.md)。

## StarLedger 工作区格式

网页只识别以下固定文件，文件夹中的其他文件会被忽略：

- `<主账本>_mobile.csv`
- `<主账本>_手机主账本.csv`（旧版兼容）
- `<主账本>_scriptable.csv`
- `<主账本>_desktop.csv`
- `StarLedgerConfig.json`
- `StarLedgerRelations.json`

同一主账本的 mobile、scriptable 和 desktop CSV 会按账单 ID 与更新时间合并。

- `StarLedgerConfig.json` 保存多主账本配置、账户资料、预算、显示选项和排序。
- `StarLedgerRelations.json` 保存各主账本的账单关联关系。
- 完整 ZIP 还包含 `StarLedgerBackup.json`，记录导出设备、时间、账本、笔数及内容码；设备名称只保存在本机设置，不会覆盖另一台设备的名称。旧 ZIP 没有内容码时，导入过程会从实际内容计算。
- 完整 ZIP 与工作区使用同一套数据规则，因此配置和账单可以一并恢复。

## 浏览器差异

- 桌面 Chrome／Edge：支持连接文件夹，显式读取并写回桌面增量；写回前需要重新核对。
- iPhone／iPad Safari：不支持 `showDirectoryPicker()`，可读取文件夹快照或导入完整 ZIP；之后的数据保存在浏览器本地，无法在后台持续写回 iCloud／网盘文件夹。
- 其他现代浏览器：核心记账、统计、IndexedDB 和 ZIP 备份可用；文件夹连接能力取决于浏览器是否实现 File System Access API。

## 本地运行与验证

运行时不依赖前端框架；请构建后通过 HTTP 服务打开，不要直接双击 `index.html`：

```bash
cd starledger-web
npm run build
python3 -m http.server 4173 --directory dist
```

然后访问 `http://127.0.0.1:4173/`。

提交前的基础校验（另按 `pages.yml` 选择相关 Chromium/WebKit 回归）：

```bash
npm test
npm run build
node --check app.js
node --check ui-runtime.js
node --check books-stats.js
node --check recognizer.js
node --check sw.js
node scripts/validate-build.mjs
node scripts/test-backup-zip.cjs
node scripts/test-cloudflare-worker.mjs
node scripts/test-auto-backup.cjs
```

## 部署与版本保护

- `main` 每次提交后由 GitHub Actions 自动校验并部署到 GitHub Pages。
- `rollback/pre-modern-ui-20261006`：现代 UI 改造前的回退点。
- `archive/web-v0.3-before-workspace-folder`：工作区文件夹改造前的 Web v0.3。
- `archive/scriptable-bridge-v0.1`：Safari + Scriptable Bridge 快照。
- `legacy/scriptable/`：旧 Core、Recognizer 和 SafariBridge 源码。

## iPhone 主屏幕小组件

在 **设置 → 数据与备份 → 桌面小组件自定义** 中预览小号 / 中号、生成只读连接配置并获取 Scriptable 脚本。开启「自动同步小组件摘要」后，保存时自动同步到 Cloudflare，读取时优先使用最新摘要，无摘要时回退到坚果云备份；点“立即备份并更新”可更新旧 ZIP 的摘要。需要分别部署新版网页与 Worker，无需额外数据库。安装步骤、更新规则和排错见 [iOS 小组件说明](docs/IOS-WIDGET.md)。

小组件 v5 支持实际数据预览、主次指标与指定账户、标签和外观编辑。保存配置并成功同步摘要或备份后，组件下次刷新自动采用新配置；生成的脚本不包含凭据。旧用户保留 Scriptable 脚本名称，覆盖代码升级一次即可。
