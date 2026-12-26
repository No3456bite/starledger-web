# StarLedger 数据模型与安全契约

核对基准：2026-12-22 main `bb87f4d`（paper 正式渲染器）。变更前以最新源码和回归样例核实实现，历史加固计划不代表当前存储结构。

## 当前生产存储
- IndexedDB `starledger-paper-production-v1` 的 `snapshot/active` 保存当前 revisioned 快照；`paper/domain/store.js` 比较 expectedRevision，再以同一 readwrite 事务保存。另一个窗口已保存时拒绝旧提交并保留草稿。
- `paper/app.js` commit 克隆状态、执行变更、同步账本、提升 revision，持久化成功后替换内存状态。不要绕过它直接修改持久状态。
- `paper/domain/migrate.js` 从旧库 `star-ledger-local-1/state` 读取账单、配置、关联与主账本，验证后迁移；旧库不应被静默删除。
- 主账本隔离：当前主账本的 rows/prefs/relations 与 otherLedgers 同时属于完整快照；选择上下文不能串账。内部分账本（book）不等于主账本。

## 账单、账户与关系
- 外部 CSV 保持 19 列兼容：id,date,type,category,subcategory,amount,account,account2,reimbursement,note,image,role,tags,currency,merchant,book,extras,created_at,updated_at。
- ID 是稳定身份；编辑保留 id 和 created_at，更新时间用于合并，不能按行号合并。未知 extras/兼容字段应保留。重复 ID、非法日期等导入异常应明确核对。
- 收入、支出、转账、借贷、余额调整各遵既有语义；普通转账不记普通收支。账户名称是数据，account/account2 按主账本引用；改名/删除必须保持引用、配置、余额一致，隐藏不是删除。原币与参考汇率分别保留；不能把未换算金额当成准确资产。
- 关系是明确关联，与多笔录入任务不同，ID、成员、角色及未知元数据保持独立。仅对明确选中的账单修改关联。
- 批量改动应用既定字段规则与恢复点；未选择字段不可被静默清空，失败不可部分提交。资金计算使用 ledger.js，不在 UI、组件或云端重复计算。

## 交换及恢复
- 目录规则：<主账本>_mobile.csv、<主账本>_手机主账本.csv、<主账本>_scriptable.csv、<主账本>_desktop.csv，StarLedgerConfig.json、StarLedgerRelations.json。按 ID、更新时间合并来源；删除标记的含义按实际入口验证。
- 完整 ZIP 增加 StarLedgerBackup.json，包含各主账本、配置、关联、摘要/内容码及派生小组件摘要。CRC 与 canonical SHA-256 校验；生成时间、设备标签和派生摘要不纳入内容码。旧 ZIP 兼容读取。
- 合并同 ID 以更新记录为准（相同时间依当前导入规则）；覆盖恢复与合并是不同操作，导入需预览及本机恢复点。完整 ZIP 仅导出可见记录，旧 ZIP 合并可能复活被删除账单，不承诺删除自动传播。
- 外部目录显式读写，不是事务数据库。写回重新核对内容码，先保存写前 ZIP，仅写桌面增量、配置和关系，保留手机源。失败尝试回退；回退失败明确提示恢复。Safari 不具备持续目录写能力，使用快照/ZIP。
- 云备份经可选 Worker/WebDAV；连接配置/密钥仅当前设备，禁止写进 ZIP、日志或测试。内容码作为基线，首次不同或两端皆变需要核对，上传前后检查版本及内容；旧 Worker 不提供服务端原子版本锁，避免并发覆盖。不同网址的 IndexedDB 独立，不能用网页发布成功证明账本同步。
- 小组件只读摘要，来源与 ZIP 同一状态；不另造财务计算。

## 维护
先读 paper/domain/{store,migrate,ledger,csv,workspace,relations,backup}.js 中相关模块和 paper/connections.js。使用合成数据、paper-tests/domain.test.mjs、complete.test.mjs、migrate.test.mjs、backup-review.test.mjs、widget-backup.test.mjs 及相关浏览器回归。任何数据/恢复语义变化应先证明原行为、兼容路径与回退；未覆盖路径明确报告。P1 永久账户 ID、P2 逐笔存储评估为历史设计候选，不能据此自行迁移。不要以 SQLite 或新后端替代当前 local-first，除非用户明确批准独立方案。
