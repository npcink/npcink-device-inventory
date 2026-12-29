# 开发收尾与工作手册

## 目的与适用范围

这份手册把项目的试点、身份事故、采集补齐、事务整改和候选发布经验整理为后续开发的默认工作方式。现行功能契约以数据模型、身份契约和 ADR 为准；当前交接见[本阶段收尾](#inventory-agent-closeout)，早期候选与实机状态见 [2026-11-26 审计候选记录](audit-candidate-closeout-2026-11-26.md)。

产品的核心价值很窄且明确：管理员维护资产；Device Agent 上传电脑硬件事实；系统以可解释、可审计的规则匹配资产并保留观测与事件；管理端可以基于这些事实提供受约束的只读分析。它不是公开查询门户、ITSM、远程运维、工单或通用报表平台。

当前精简范围与重开条件见 [ADR-022](decisions/ADR-022-ledger-cli-simplification.md) 和 [ADR-025](decisions/ADR-025-inventory-query-history.md)。先读已有归档，再决定是否恢复能力。员工上传，管理员维护台账，跨设备分析使用只读 CLI。

上传错误、有限重试、分层验收和 Git/worktree 收尾按[上传可靠性开发与收尾规范](upload-reliability-and-closeout-standard.md)执行；[2026-11-18 交接](upload-session-closeout-2026-11-18.md)保留当时证据；同一事项以最新核验范围为准。

## 当前不可随意突破的边界

- 顶层资产类型只有 `computer` 和 `custom`；其余分类使用 `category`。
- 资产、身份、观测、事件四表分别承担业务记录、匹配证据、硬件快照和审计时间线，不能混为一个“设备指纹”字段。
- 写操作留在已授权的 WordPress 管理端；受信任的 WP-CLI 可在 `manage_options` 权限下只读巡检，不恢复匿名查询或访问码。
- 按[本地 AI 操作指南](../AGENTS.md)选择查询，新的分析需求先用[现有 CLI](inventory-cli-review.md)完成真实任务。记录反复缺少的事实，再补最小查询。Web 保留发现异常、核对和人工操作；命令与页面合用统计规则，不为每类临时报表建页面。
- 不恢复独立分析中心、固定更新规则或自动折旧。重要变更仍保留审计；异常复核只有管理员能确认，CLI 不写入。
- 做减法前先独立归档基线、调用方、取舍、验证和回退条件，之后回填实际验收与未覆盖项。
- 服务端根据上传事实计算身份，不信任客户端传入的身份哈希；身份冲突必须失败关闭，绝不自动合并资产。
- 资产编号是可变管理字段，不是硬件身份；编号复用前必须先处理旧资产并核对身份、观测和 latest 指针。
- 已归档资产是保留历史的非业务记录：仍占用原编号，但不参与普通列表、统计、分析、采集趋势或资产表格导出；设备上传命中归档资产时返回 `409 asset_archived`。完整备份仍保留其资产、身份、观测和事件。具体边界见 ADR-012。
- 已报废资产仍参与历史台账与审计并保留采购价，但二手市场价和当前账面净值必须为零；该不变量由服务端覆盖单台、批量、导入和恢复写入，历史数据在接入当前基线前离线核对，不再自动重放旧修正迁移。归档不会触发这项清零规则。
- 磁盘、内存、显卡、USB 网卡、当前 MAC 和 CPU `ProcessorId` 是快照或辅助核对信息，不进入自动身份摘要。
- 显示器、物理硬盘、网络路由和电池等新增字段默认进入观测层；采集失败允许部分为空，不阻断其他硬件事实上传。

边界来源见 [`ADR-003`](decisions/ADR-003-pre-ga-scope-reset.md) 和 [`ADR-004`](decisions/ADR-004-hardware-identity-v2.md)。新需求若要改变其中任一条，应先补 ADR，说明真实使用场景、权限边界、失败行为、迁移方式和验收指标。

## 从历史中得到的开发方法

### 先用真实事实缩小问题

先检查已有数据、真实设备或可复现 fixture，再决定是否改模型。35、103、133、174 的实机试点证明：两台同型号 Dell 的 CPU `ProcessorId` 可以相同，而 UUID、主板序列号和永久 PCI MAC 不同；133 的固件 UUID 和主板序列号是占位值，却有可用的永久 PCI MAC。由此形成了当前“独立强信号 + 受约束的 PCI 永久 MAC”规则，而不是凭直觉把 CPU 型号或当前 MAC 当主键。

结论应同时记录反例和边界：TPM 在试点中不可用，`notUserRemovable` 不能可靠区分板载网卡，USB/虚拟网卡不能用于自动匹配。

### 以可解释的多个信号替代黑盒指纹

身份事实可以多条并存，但每条都有名称、来源和置信度。当前 v2 身份为：有效系统 UUID、有效主板序列号，以及仅限物理非虚拟 PCI 网卡的永久 MAC。服务端一次计算全部证据；证据属于不同资产时返回 `409 identity_evidence_conflict`。这让“为何匹配、为何拒绝”都可追溯。

兼容代码必须有退出条件。用户确认项目仅本人使用，已按 ADR-017 删除 v1 过渡查询、历史数据库迁移链和旧字段别名。运行时只使用三种 v2 身份及当前备份结构；3.2.3 备份附带的冗余旧价格字段被忽略，旧 v1 身份在恢复预览中明确计数并跳过。其他旧数据先备份、离线核对和转换，不在上传路径自动纠正。32/35 串号事件仍是保留当前冲突保护、禁止编号猜测归属的历史依据。

### 控制复杂度：删除未证实的承诺

复杂度不只来自代码行数，也来自可见功能、API、状态、迁移和测试组合。此前已经删除或收缩了公开查询、多代长期兼容、可写分析流程和多种顶层资产类型；不要仅因“以后可能需要”恢复它们。已有可靠边界（四张业务表及短期复核表、事务化上传、HMAC、备份恢复、发布门禁）也不要为追求“更整洁”而整体重写。

对大组件的拆分以清楚的工作区边界和可独立验证为前提，不以文件行数作为唯一理由。

## 变更工作流

1. **定范围**：写清用户动作、数据写入、权限、失败结果和不做什么；判断是 bug 修复、局部增强还是需要 ADR 的架构改变。
2. **找证据**：优先读取现有契约、fixture 和真实样本；把可验证的假设写成最小复现或 golden vector。
3. **先改契约，再改实现**：涉及上传、身份、备份或 REST 的修改，先更新相应契约和 fixture；服务器仍是写入规则的唯一裁决者。
4. **保持失败安全**：身份冲突、无有效身份、权限不足、签名无效和备份冲突都应拒绝写入，并返回可行动的错误。
5. **分层验收**：先跑受影响的 fixture/单测，再跑静态检查与构建；发布候选还要验证最终 ZIP、Docker WordPress 和真实桌面升级路径。
6. **收尾**：更新当前文档入口、ADR 或发布记录；把一次性探针、试验或兼容层写明用途和删除条件，不把临时产物提交到仓库。

生产数据修复必须使用“完整备份 → 固定目标预检 → 单事务执行 → 审计记录 → 修复后完整备份 → 删除一次性工具”的闭环。禁止凭显示编号或数组下标直接改库；必须同时核对资产 UUID、身份值、观测硬件事实和预期数量。

修复说明同时写明资产编号、数据库ID及UUID，避免把“数据库ID192”误当作“正式编号192”。相同UUID/MAC不能替代物理核验；管理员确认独立设备后，不执行身份与观测的整体合并。上传被身份校验拒绝时，先用已有本地硬件导出取得证据，不要求先成功上传，也不为单次事故直接新建管理员入口。实际案例与已撤回建议见[9月身份清查复盘](identity-reconciliation-retrospective-2026-09.md)。

## 最小验证矩阵

| 改动范围 | 至少执行 |
| --- | --- |
| WordPress 身份、上传、迁移或备份 | `npm run check:fixtures`、`composer run phpstan`、`composer run phpcs` |
| Rust 采集或桌面端 | `npm run check:desktop-quality` |
| Windows 身份探针 | `npm run check:windows-identity-probe`，并用真实机器样本确认边界 |
| 管理端界面 | `npm run check:fixtures`、`npm ci --prefix vite-admin && npm run build --prefix vite-admin`，再做受影响流程的后台冒烟 |
| 正式发布候选 | `npm run build:release && npm run check:release`；可用 Docker 时再执行 `npm run check:docker`；按 [`release-readiness-checklist.md`](release-readiness-checklist.md) 记录人工与桌面验收 |

不要把“本地构建通过”当作发布完成。正式桌面发布还要核对 tag、版本契约、Windows/macOS 资产、更新清单和签名；插件发布还要核对最终 ZIP 与 Plugin Check。

- 关系到数据库、缓存或真实 HTTP 边界的变更，除 fixture 外，在隔离 WordPress/MariaDB 上断言实际结果，而不只检查 HTTP 200。趋势按站点日历计算起止边界后转换至 UTC，按本地日期归桶；跨时区日界和夏令时夹具使用实际发生的历史转换，不把未来排期写成固定断言。发现平台分歧时先核对运行时的 tzdata 和 IANA 变更，不放宽时间边界断言。
- 大列表默认返回轻量字段，完整数据按需读取；明确限制条数或页数，超限报错，不把截断结果当作完整分析或导出。基准注明数据规模、响应字节、计时范围及未覆盖的网络环节。
- 导入预检只读取本批输入涉及的编号，包含占用编号的归档记录；查找失败时阻止提交并提供重试，不把失败当作无冲突。预检不是写入授权，也不替代服务端事务与最终冲突校验。
- 审计收尾按原编号记录处置、证据及仍未覆盖的范围；把已修复、仅补验证、设计保留和待验分开。收尾文档先写最终状态，早期快照另标历史，不把后续文档提交当作已验包的构建来源。
- WordPress 管理菜单和插件操作链接先查标准文本域的原文，再使用必要的语言回退；不要按 locale 直接跳过已有语言包。通过 `check:docker` 验证隔离语言目录中有包与无包的实际菜单和链接。PHP 入口可翻译不等于 React 工作台支持多语言。
- 收尾固定源码 SHA、CI 和每份制品哈希（如有），区分 fixture、隔离实库、浏览器、实机和正式发布证据。沿用旧制品时注明真实来源、校验字节并核对相关源码和构建工作流差异。清理 worktree 前核对独有提交、未提交文件和忽略产物；先保存证据，再清理已核准的分支和 worktree。参见[审计候选收尾实例](audit-candidate-closeout-2026-11-26.md)。

### 后台界面探索性 QA

改后台前先读[后台布局规范](admin-layout-standard.md)，按页面规则和验收清单执行。

- 记录实际内容视口（`innerWidth × innerHeight`）、缩放、浏览器、WordPress 版本与语言；不要用浏览器外框尺寸代替。覆盖报障尺寸、临近断点、宽屏低窗口，以及零条、有数据、长文本和多错误行。先记录原站实际加载的 URL（含版本参数）和 CSS/JS 响应哈希，再与制品对比；产品版本和资源时间戳不是同一构建的证明。不要靠清缓存、硬刷新或重装掩盖基线差异。
- 弹窗分别验背景可见性、层级、背景指针/键盘隔离、首屏主按钮、内部滚动和错误可读性；分别检查打开时的初始焦点、打开后 Tab / Shift+Tab 的焦点循环和关闭后的焦点回归；对照动效前后并记录跳出时的实际元素。背景可见不等于能操作；鼠标未命中也不等于键盘已全部验收。仅在证明背景控件实际受影响时按交互缺陷处理；修复范围优先限制在受影响的工作区或弹窗。
- 窄屏预检不用先横滚就能识别行号、错误字段和修正提示；详情可以展开。单独证明「错误行在预检中被排除」和「已提交批次遇写入失败时事务回滚」。用合成数据在隔离站复验，原站预检不提交。
- 日期、瞬时值和无时区的历史记录分别处理。只有带明确偏移的瞬时值才转到站点时区；数据库当前会话时区不能作为旧记录的逐条证据，尤其是恢复或合并备份后的 `DATETIME`。
- 区分模拟后台、真实隔离 WordPress、原 QA 环境和 Agent 安装实机；最终候选记录其源码 SHA、ZIP SHA-256 与页面实际资源，不继承旧包或模拟结果。一次未复现不证明已修复；按原编号明确设计保留、暂缓、待复现和待实机。参见[探索性 QA 处置表](exploratory-followup-2026-12-03.md#24-项处置表)。

## 当前运行与后续观察

2026-11-26 核对 GitHub 正式插件仍为 `3.2.3`。当前候选源码为插件 `3.2.4`，推荐 Agent `0.4.7`、最低兼容 `0.4.6`。合并、预览打包和实机验收分别记录；Windows / macOS 安装、升级、真实上传以及正式签名与公证不能由 CI 替代。见[实机交接](agent-0.4.7-real-device-handoff.md)。

- 上一阶段发布候选为 WordPress 插件 3.1.4 与 Device Agent 0.3.3，历史记录见 [`release-verification-2026-08-10-v3.1.4.md`](release-verification-2026-08-10-v3.1.4.md)。
- 部署顺序必须是先升级插件，再部署 Agent；否则新 Agent 的身份事实和错误语义可能无法按当前契约处理。
- 当前工作区已移除 v1 过渡路径，见 ADR-017；历史发布记录中的兼容规则不再约束当前实现。部署含旧数据的其他站点前先离线转换，并核对身份、观测和 latest 指针。
- 对 133 这类只依赖 PCI 永久 MAC 的设备，网卡更换后需要人工确认资产关系，不能自动把新身份并入旧资产。
- 正式环境采用轻量诊断：Agent 反馈 JSON + 稳定错误码 + WordPress 身份/观测/事件；不常驻完整请求与命令输出面板。
- 未出现重复、可量化的真实使用需求前，不扩张功能范围；出现后从本手册第一步重新开始。

## 文档导航

- [`analysis-component-refactor-retrospective-2026-08-13.md`](analysis-component-refactor-retrospective-2026-08-13.md)：分析页组件化、重复渲染根因、收尾检查清单和可复用重构规范。

- [`asset-data-model.md`](asset-data-model.md)：运行时数据模型。
- [`identity-contract.md`](identity-contract.md)：身份算法、请求 schema 与错误语义。
- [`decisions/ADR-003-pre-ga-scope-reset.md`](decisions/ADR-003-pre-ga-scope-reset.md)：产品范围。
- [`decisions/ADR-004-hardware-identity-v2.md`](decisions/ADR-004-hardware-identity-v2.md)：v2 身份选择；迁移部分已由 ADR-017 替代。
- [`decisions/ADR-006-guard-legacy-identity-migration.md`](decisions/ADR-006-guard-legacy-identity-migration.md)：旧迁移保护的历史记录，已由 ADR-017 替代。
- [`decisions/ADR-017-remove-historical-compatibility.md`](decisions/ADR-017-remove-historical-compatibility.md)：删除历史兼容层，采用当前结构、字段和身份契约。
- [`decisions/ADR-007-keep-production-diagnostics-lightweight.md`](decisions/ADR-007-keep-production-diagnostics-lightweight.md)：正式环境保持轻量诊断的决定。
- [`decisions/ADR-008-separate-asset-number-identity-and-observation.md`](decisions/ADR-008-separate-asset-number-identity-and-observation.md)：资产编号、设备身份和硬件观测的责任边界。
- [`decisions/ADR-009-restore-read-only-analysis.md`](decisions/ADR-009-restore-read-only-analysis.md)：只读分析、组合查询、价值口径和被排除的可写工作流。
- [`decisions/ADR-012-treat-archived-assets-as-business-excluded-records.md`](decisions/ADR-012-treat-archived-assets-as-business-excluded-records.md)：归档记录、业务计算、采集拒绝、编号保留和不建设回收站的统一边界。
- [`admin-read-only-analysis-development-standard.md`](admin-read-only-analysis-development-standard.md)：只读分析的数据、查询、界面、权限和验收规范。
- [`read-only-analysis-restoration-retrospective-2026-08-06.md`](read-only-analysis-restoration-retrospective-2026-08-06.md)：本阶段恢复分析功能的历史、真实数据证据和开发经验。
- [`asset-type-archive-admin-ui-development-retrospective-2026-08-06.md`](asset-type-archive-admin-ui-development-retrospective-2026-08-06.md)：设备类型、归档边界、导出保护、后台表单和 PCP 收尾经验。
- [`v3.1.4-asset-lifecycle-admin-quality-retrospective-2026-08-10.md`](v3.1.4-asset-lifecycle-admin-quality-retrospective-2026-08-10.md)：3.1.4 设备类型、归档/报废、财务口径、硬件摘要、界面精简和全链路发布规范。
- [`device-identity-collection-release-retrospective-2026-08-05.md`](device-identity-collection-release-retrospective-2026-08-05.md)：本阶段问题、根因、方法和发布闭环复盘。
- [`device-upload-troubleshooting-and-operations.md`](device-upload-troubleshooting-and-operations.md)：Agent 与 WordPress 分层排障和生产修复规范。
- [`windows-identity-and-asset-reconciliation-incident-2026-08-05.md`](windows-identity-and-asset-reconciliation-incident-2026-08-05.md)：133 采集故障与 32/35 串号的完整复盘和修复规范。
- [`release-readiness-checklist.md`](release-readiness-checklist.md)：发布门禁。
- [`windows-hardware-identity-pilot.md`](windows-hardware-identity-pilot.md)：实机试点方法与原始结论。


## 管理端模块与加载约束

- `vite-admin/src/pages/index.tsx` 只负责资产台账、变更记录和设置导航。表格导入导出位于台账，备份恢复位于设置。
- 共享数据/财务、展示、表格导入导出、缓存和详情转换位于 `pages/shared`；共享层不得反向依赖业务工作区，避免循环依赖。
- 工作区使用 `React.lazy`；低频弹窗通过 `DeferredPanel` 首次打开时加载，此后保留挂载以运行原有关闭动画及重置逻辑。
- 不手工拆分 Ant Design vendor chunk。内容哈希 chunk 与 Vite manifest 一起打包；`check:bundle-budget` 同时约束入口、外壳、默认资产页和全部 JS 体积。
- WordPress 加版本参数的 `dist/index.js` 只导入内容哈希入口。懒加载 chunk 必须和这个加载器走同一个应用模块 URL，避免双重启动和 React Query 上下文丢失。验收时使用生产构建打开真实 WordPress 后台，不能只看 Vite 预览。
- 后台基础样式限于 `.npcink-v3-app`，不要向 WordPress 壳层注入全局重置。修改后用折叠与展开的 WordPress 菜单回归，并操作挂载在应用容器外的弹窗、下拉菜单及表单校验。
- 整改依据、测试证据及剩余依赖提示见 [2026-10-26 整改记录](project-remediation-2026-10-26.md)。

## 写事务与缓存边界

- 数据库成功 COMMIT 或 ROLLBACK 后，再失效受影响仓库的缓存；事务中的提前失效不能替代提交后的失效，其他连接可能已把旧提交态填入新版本。
- 按 ID 查询与列表查询均须遵循同一失效契约，不得留下不带版本的对象缓存键。
- 关联 UPDATE 的 false 必须向上传递，使调用方回滚；0 行变更是否成功应按业务语义判断，不能统一当作失败。
- 本轮回归证据见 [2026-10-27 本地复查](local-project-review-2026-10-27.md)。

## 备份查询失败边界

- wpdb 的空数组／null 同时可能表示空结果或 SQL 错误。导出分区和恢复查重须立即检查 `last_error`，不得把错误转换为成功的空备份、记录不存在或跳过关联。
- 恢复预览失败应返回结构化 REST 错误；实际导入在后续查询失败时也须撤销此前已完成的更新。独立 fixture 之外，应在隔离 MariaDB 中验证真实返回值与回滚。

## 完整采集、质量与展示规则

- 对照“真实来源→采集JSON→请求→数据库→REST→详情”逐层定位丢失；旧快照不包含的字段必须重新采集，不通过前端推测补齐。
- 规范视图与原始来源保真保存，未知值用可空状态表达；`0`、`false`、空值和查询失败各有含义。隐藏空字段只改变展示，不删除事实，也不隐藏重要失败诊断。
- 物理盘、分区和卷分别统计；内存按模块展示品牌、容量、插槽及速度单位；8GiB显存不能用32位`AdapterRAM`推断。来源不可靠的旧值标为待核实。
- 部件关联使用真实标识及唯一匹配，存在歧义就说明原因，不按数组顺序、同容量、相似名称或第一张卡配对。
- 核心库存优先，可选探针受预算约束；局部失败保留已完成结果。记录每源状态、耗时及限制，不把进程级成功等同于每个子查询成功。
- 普通上传、完整检查与导出共用采集入口；HTTP观测schema、库存缓存marker、签名版本分别维护，不能因其中一个未变而复用已过期缓存或鉴权方式。

具体参数与来源边界以[采集整改](collector-remediation-2026-10-27.md)、[部件关系](component-relations-2026-10-27.md)及[恢复与授权合同](collection-resilience-and-auth-2026-10-27.md)为准。

## 跨平台候选与错误处理规则

- 测试脚本先验证执行器自身：退出码、stdout/stderr、UTF-8、中文参数、超时及后代进程回收。Windows PowerShell5.1/7和CRLF文件都要在对应环境验证，macOS的PowerShell成功不能代替Windows语义。
- Tauri JavaScript API与Rust运行时按实际解析版本核对配套关系，构建开始即检查；产品版本相同不能证明依赖可一起打包。
- 分开记录源码commit、CI run、插件ZIP、安装包、签名和manifest哈希。源码修复后，旧安装包仍对应旧commit；同名版本不会自动包含新修复。
- Docker或Plugin Check验过的ZIP必须是发布的同一份字节。候选验收后源码或制品发生变化就重新记录候选，不覆盖既有正式版本。完整流程见[ADR-018](decisions/ADR-018-accept-immutable-release-candidates.md)。
- JSON错误只展示本地建议、HTTP状态和有长度/字符限制的机器码；非JSON响应明确说明无法确认结果。远端`message`、HTML和原始响应体不进入弹窗或常驻客户端日志。
- 每次阶段收尾都注明已实现、已本地验证、已目标平台验证、待实机及待发布的边界；会话归档前将未完成事项和证据入口写入项目文档。

### 2026-12-27 交接：界面已验，发布单独放行

- 当前产品边界延续 ADR-019、022、025；旧精简工作见[阶段归档](archive/scope-simplification-session-closeout-2026-11-27.md)，交互与复验差异见[布局规范](admin-layout-standard.md)。[探索性测试](exploratory-followup-2026-12-03.md)的 24 项为分类处置，不是 24 项全通过；弹窗开启瞬间的键盘焦点仍需稳定复现证据。无新证据不恢复已退出的页面或诊断路径。
- `1c2f62a` 是 3.2.7 本地打包源。相较 v3.2.6 无数据库、上传协议或 Agent 修改；不要据此推断 GitHub 发布也仅涉及插件。核对最新已发布标签而非最新草稿：本次正式基线 v3.2.3，v3.2.6 / Agent 0.4.9 为草稿。内部手工安装无需商业签名，但不替代公开发布的签名、清单与升级验收。不得把草稿改成正式版来绕过基线，也不覆盖旧包。
- 实机交接：在授权测试机用 0.4.9 手动安装或升级，核对配置保留、HTTPS 重采、成功回执、原资产归属及单次新增观测；故障复现时再查代理、重试与退出。旧客户端低于 0.4.6 不能假定兼容。未测平台和自动更新保持未验。
- 预览遵循本机 wp119 指南与 ai-doc 的 119 Docker 规范；同引擎共存以项目锁、在途及实际剩余预算为准。到期按完整 ID 核对本会话容器、网络、私有目录和入口，复核 Cloud 预算。临时入口、计时器和 SSH 失联都不是清理成功的证据。发布与生产升级按[发布清单](release-readiness-checklist.md)分别记录包摘要、数据库及插件备份、回退点和实际结果。

### 2026-12-29 交接：Windows 真机已验，发布仍单独放行

- 见[生产修复及两台真机复查](identity-cross-version-reconciliation.md)。交付的 Windows 0.4.9 安装包来自 v3.2.6 草稿 `b57e34e`、运行 `51909264383`，SHA-256 `1e6d26d159ebeaf2684529b9c5128642ebdefa1502aeb86d2b99d6e0f1ef84b2`。联调的 3.2.7 插件 ZIP 来自 `3d1d046`，摘要见 [ADR-024](decisions/ADR-024-local-ai-remote-cli.md)。不是一组新标签制品。
- 在 `3aed9dd` 上仅调整 Tauri 锁文件的 zbus 依赖链（5.17.0 → 5.19.1，RUSTSEC-2026-0724）。本地两份锁文件审计通过，仍有非阻断告警。对比 v3.2.6，`cargo tree --locked` 的 normal/build/features 图在 Windows x64 MSVC 及 macOS arm64 一致，Linux x64 变化。未将图一致视为重新构建的包字节一致。未改采集算法、上传接口或插件实现。
- 正式基线仍为 v3.2.3；按 ADR-018 保留旧草稿不覆盖。新标签构建前复核版本与发布范围；新制品需重新核对独立校验和、更新签名、平台签名及安装升级证据。未授权打标签或公开发布。

<a id="inventory-agent-closeout"></a>

### 2026-12-29 · 本地 AI 接入与生产换包收尾

- **已交付**：插件 3.2.7 源码 `f80688a` 已在 master，[质量检查 9/9](https://github.com/npcink/npcink-device-inventory/actions/runs/52524301637)。生产 ZIP SHA-256 `fdf0eec5f7fab5593b66c1a947d793d3590fe8f658ac92147c198afdfc83d73a`。这是同版本换包，不是上节的联调包或公开 Release。换包前备份数据库和原插件，核对清单后原子交换目录，部署后 125 个文件匹配。私有回退点见本机该包旁的 `production.txt`。未改表；回退前核对在途写入及两侧清单，优先换回原目录，不直接覆盖数据库。备份完整性检查不等于整库恢复演练。
- **使用与验证**：见 [ADR-024](decisions/ADR-024-local-ai-remote-cli.md#agent-setup)。后台只负责授权与维护，跨设备分析复用只读查询。新问题优先核对事实及授权是否足够，不为每个提问增加页面。身份冲突以归属、收据和历史观测复核，不按编号或相同型号自动合并；两台 Windows 重采证据见[身份修复记录](identity-cross-version-reconciliation.md)。界面按[布局规范](admin-layout-standard.md)在实际 WordPress 内检查菜单、窄屏、滚动后固定列和异常状态；旧包的全页测试不替代新包实测。
- **仓库**：本轮无开放 PR 或附加工作树。四份独立打包克隆的源码差异、基线及构建产物已私有归档，独立恢复核对后清理。私有归档 `closeout-f80688a` 保留浅历史边界。按[收尾规范](upload-reliability-and-closeout-standard.md)保留两个非本轮分支：`codex/fix-windows-network-identity-0-3-1`（`c284214`，三个等价补丁，迁移保护有差异，`75e48a6` 排障改动未整体集成），`sync/ocr-timeout-45`（`4d71ab0`，PR #11 已关未合，主线仍为 30 分钟）。不自动恢复旧能力；独有改动经专项审查并明确处置后再清理。
- **另案发布**：按[发布清单](release-readiness-checklist.md)和[候选流程](github-release.md)重新确认最新正式标签。收尾时基线为 v3.2.3，范围包含桌面端；v3.2.6 是草稿。新候选需通过隔离安装与恢复、独立摘要、更新签名、平台签名及目标系统安装升级验收，再发布同批制品。未打新标签，未公开发布。
