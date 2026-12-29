# Npcink Device Inventory

Npcink Device Inventory 是一个 WordPress 设备资产管理插件，用于小型团队维护设备资产、采集快照、身份匹配和事件时间线。

本轮已收缩运行监控、通用系统排障、完整度评分和更新计划草案，见[精简记录](docs/scope-simplification-2026-11-10.md)。

当前产品范围、开发约束和发布入口见
[`docs/development-playbook.md`](docs/development-playbook.md)。硬件身份以
[`docs/identity-contract.md`](docs/identity-contract.md) 为准；历史 v1 身份
文档不代表当前上传行为。

本阶段设备身份、资产编号、硬件采集和发布经验的集中复盘见
[`docs/device-identity-collection-release-retrospective-2026-08-05.md`](docs/device-identity-collection-release-retrospective-2026-08-05.md)。

当前工作区按单用户范围移除了旧迁移链、旧字段别名和旧导入形态，见
[ADR-017](docs/decisions/ADR-017-remove-historical-compatibility.md)。

## 本地 AI 只读查询（开发版，Node 22+）

管理员打开「设置 → AI 数据访问 → 连接 AI 与管理令牌」，点击「复制给 AI」并发给本地 Agent。指令仅包含公开站点地址、同源 HTTPS 下载地址、文件 SHA-256 和操作说明，不包含令牌。Agent 核验工具后，由管理员在自己的终端完成授权，确认后再由 Agent 核对本站并查询概况。校验值用于检查文件一致性，不代替对站点的信任。

Agent 默认将 CLI 保存在当前用户主目录下的 `.npcink/inventory/npcink-inventory.mjs`。再次接入时先校验已有文件，匹配则复用，不匹配则停止，不自动覆盖。首次授权时回到同一弹窗点击「创建只读令牌」，完成本机配置后再关闭，令牌仅显示一次。

手动接入：展开「手动接入 CLI 与查询示例」，下载单文件 `npcink-inventory.mjs`（不含凭据）。在下载目录执行下列命令时去掉 `bin/`；源码目录保留 `bin/`。

管理员在设备盘点设置中创建 **AI 只读令牌**，不是上传令牌。macOS 上由管理员手动执行 `node bin/npcink-inventory.mjs login`，依次输入 HTTPS 站点和令牌（均隐藏输入），保存后用 `status` 核对站点及连通性。不要将令牌发给 AI。

```sh
node bin/npcink-inventory.mjs status
node bin/npcink-inventory.mjs overview
node bin/npcink-inventory.mjs identity --reviews --since=1h
node bin/npcink-inventory.mjs collection --all  # 仅获准全站查询时
```

`logout` 仅删除本机条目，撤权请在站点停用令牌。钥匙串避免明文配置，不隔离拥有同用户完整 Shell 权限的程序。其他系统或测试环境可同时提供 `NPCINK_INVENTORY_URL`、`NPCINK_INVENTORY_TOKEN`，不会与钥匙串混用。详见[巡检边界](docs/inventory-cli-review.md)。

## 服务器只读巡检（WP-CLI）

在启用插件的 WordPress 根目录执行。以下 `admin` 和 `42` 分别替换为当前站点的管理员登录名、上一步查到的数字资产 ID。多站点加 `--url=<目标站点>`。

```sh
wp npcink inventory overview --user=admin
wp npcink inventory collection --limit=25 --user=admin
wp npcink inventory asset 42 --user=admin
wp npcink inventory quality --user=admin
wp npcink inventory changes 42 --user=admin
wp npcink inventory hardware --user=admin
wp npcink inventory identity 42 --user=admin
wp npcink inventory value --user=admin
```

输出 JSON。列表每页至多 25 条。`value` 包括未归档自定义资产，其他列表只查未归档电脑。`pagination.nextAfterAssetId` 不为 `null` 时，使用 `--after=<nextAfterAssetId> --through=<throughAssetId>` 继续，不要把第一页当成整站。总览的每日观测是次数而非设备数。只在受信任的运维环境使用，不授予 AI 通用服务器权限。详见[巡检边界与整改记录](docs/inventory-cli-review.md)。

后台只保留资产台账、变更记录和设置。在台账“更多”导入或导出表格，在电脑详情核对最近两次采集，在设置中备份恢复。更新建议按需使用 `hardware` 查询配置；需要采购金额时再单独查询 `value`，按资产 ID 对齐。系统不再自动折旧或推荐淘汰。见 [AI 操作指南](AGENTS.md)。

旧 CSV 的“账面净值（估算）”列有值时，导入财务信息须先删除该列或核实后改为“登记净值”。旧 JSON 备份保留金额及来源，忽略已撤下的折旧、更新参数。参见 [精简决策与回退](docs/decisions/ADR-022-ledger-cli-simplification.md)。

## 组成

- `npcink-device-inventory.php`：WordPress 插件入口。
- `admin/`：后台菜单、资源加载与接口初始化。
- `includes/`：插件生命周期、数据库、REST API、WP-CLI 和业务服务。
- `vite-admin/`：后台 React 管理端，构建产物由插件后台加载。
- `ele-rs/`：Rust/Tauri 设备采集与上传客户端。
- `docs/`：数据模型、发布流程、验证记录和历史归档。
- `scripts/`：发布包、桌面更新清单和本地备份恢复验证脚本。
- `tests/`：离线夹具和回归验证脚本。
- `sj/`：WordPress.org 提交资料、展示素材和审核沟通文案归档。

设备上传客户端以 `ele-rs/` 为准。
各平台硬件字段的实际覆盖、已知限制和补齐顺序见
[`docs/hardware-collection-coverage.md`](docs/hardware-collection-coverage.md)。

## 数据模型

v3 使用统一资产模型，详细契约见 `docs/asset-data-model.md`。插件运行时使用 WordPress 数据库前缀加以下表名：

- `npcink_assets`：资产主表。
- `npcink_asset_identities`：资产身份与匹配信号。
- `npcink_asset_observations`：客户端采集、导入或人工录入的资产快照。
- `npcink_asset_events`：统一事件和审计时间线。
- `npcink_identity_reviews`：开发版短期复核表，保存 7 天脱敏冲突记录；符合条件的上传可加密暂存最多 24 小时供管理员确认。不计入台账，不进入插件 JSON 备份。

设备上传使用 schema 5 硬件事实。服务端会独立计算系统 UUID、主板序列号和永久 PCI MAC 三类 v2 身份；多条证据互相指向不同资产时返回 409，不自动合并。旧 v1 身份算法和升级定位已移除，详见 [`docs/identity-contract.md`](docs/identity-contract.md)。

主要 REST 入口：

- `POST /wp-json/npcink-device-inventory/v1/device-observations`：软件端上传采集事实。
- `GET /wp-json/npcink-device-inventory/v1/device-observations/verify`：校验软件端上传授权与连通性。
- `GET|POST /wp-json/npcink-device-inventory/v1/assets`：管理资产列表与新增资产。
- `POST /wp-json/npcink-device-inventory/v1/assets/batch`：在一个事务中批量更新或归档资产；批量新增请使用资产新增接口逐条提交，或使用导入接口。
- `POST /wp-json/npcink-device-inventory/v1/assets/import`：在一个事务中按表格导入资产。
- `POST /wp-json/npcink-device-inventory/v1/assets/import/lookup`：导入预检，按 `assetNumbers` 精确查找，每次最多 100 个编号，包含已软删除的资产，不写入数据。
- `GET|PATCH|DELETE /wp-json/npcink-device-inventory/v1/assets/{uuid}`：资产详情、更新、软删除。
- `GET /wp-json/npcink-device-inventory/v1/assets/{uuid}/identities`：只读查看资产身份；身份由采集入库或备份恢复流程认领。
- `GET /wp-json/npcink-device-inventory/v1/assets/{uuid}/observations`：资产采集快照。
- `GET|POST /wp-json/npcink-device-inventory/v1/assets/{uuid}/events`：资产事件时间线。
- `GET /wp-json/npcink-device-inventory/v1/events`：跨资产事件时间线。
- `GET /wp-json/npcink-device-inventory/v1/analysis/collection-trends`：按站点时区汇总的采集趋势。
- `GET /wp-json/npcink-device-inventory/v1/analysis/hardware-observations`：硬件观测对照分页。
- `GET|PATCH /wp-json/npcink-device-inventory/v1/settings`：插件设置。
- `POST /wp-json/npcink-device-inventory/v1/observations/cleanup`：按保留策略清理观测。
- `POST /wp-json/npcink-device-inventory/v1/client-tokens`：创建软件端授权码。
- `PATCH|DELETE /wp-json/npcink-device-inventory/v1/client-tokens/{id}`：启停或删除软件端授权码。
- `GET /wp-json/npcink-device-inventory/v1/backup`：在一个数据库一致性快照中导出所选备份区段。
- `POST /wp-json/npcink-device-inventory/v1/backup-restore`：校验、预览或导入 JSON 备份。

默认资产列表不含完整硬件快照；分析或需要硬件列的导出请传 `includeHardware=true`，电脑列表同时返回 `missingFields`。历史对照传 `changesOnly=true` 时只返回两次观测引用、可比字段与变化，不传时保留原始对照格式。

插件设置保存在 `npcink_device_inventory_v3_options`。上传授权码保存在独立的非自动加载选项中。卸载时仅当设置中允许删除数据时，才会删除插件表和设置项。

## JSON 备份恢复契约

后台“JSON 备份导出/导入”用于同版本插件之间迁移或归档业务数据。导出由服务端在同一个数据库一致性快照中完成，避免前端逐页请求得到跨时点数据；导入接口接受 `npcink-device-inventory/v3-admin-export` schema，默认先用 `dryRun: true` 生成预览摘要，再由管理员确认后执行实际导入。

- 备份 JSON 最大 50 MiB，恢复请求包装层最大 51 MiB；每个数据区段最多 10000 行，`identities` 会按嵌套身份明细展开计数。导出和恢复使用同一组限制。
- dry-run 会返回 `available`、`planned`、`skipped`、`conflicts` 和 `warnings`；即使存在冲突也返回成功预览，前端会阻止继续导入。
- 非 dry-run 导入如果存在冲突会返回 409；schema 不匹配返回 422；体积或行数超限返回 413。
- 资产按 UUID 和资产编号合并。UUID 与资产编号命中不同资产时视为冲突；仅资产编号命中时会更新资产字段但保留正式站点原 UUID。
- 资产缺少 UUID 时会在实际导入时生成新 UUID 并在预览中提示；资产缺少 `createdAt` 或 `updatedAt` 时会使用导入时的当前时间。
- 备份恢复以当前字段 `secondHandMarketValue` 为准；允许 3.2.3 导出附带冗余 `residualValue`，但不使用它回填价格。缺少当前字段而只有旧字段时返回 422。恢复仅写入三种 v2 身份，备份中两种已停用 v1 身份计入跳过数量并提示；未知身份类型和扁平身份组返回 422。
- 设备匹配标识按 `identity_type + identity_value` 全局去重；同一标识属于其他资产时视为冲突，备份内重复项会跳过并提示。
- 电脑采集快照和变更记录要求备份内时间有效；缺失或无效时间不会被替换为当前时间，而是跳过并提示。
- 设置只恢复保留天数、资产编号前缀、部门列表和卸载删除开关。上传授权码和客户端上传基础 URL 不会从备份恢复。
- 导入会先保存原设置；如果表数据写入失败，会回滚表事务并恢复原设置。

## 认证与接口

REST namespace 为 `npcink-device-inventory/v1`。

- 管理端接口需要当前用户具备 `manage_options` 权限，并通过 WordPress REST nonce。
- 设备上传使用 `/wp-json/npcink-device-inventory/v1/device-observations`，必须使用后台生成的完整授权码。签名v2绑定方法、REST路由、Token ID、timestamp、nonce及原始body hash；旧客户端需配套更新，现有授权码可保留。合同见[异常恢复与上传授权](docs/collection-resilience-and-auth-2026-10-27.md)。
- 新建授权码时只显示一次完整密钥和桌面导入 JSON；之后只能启停或删除，服务端不提供密钥回读。
- 软件端可填写站点首页、`/wp-json`、`/wp-json/npcink-device-inventory/v1` 或完整上传 endpoint，客户端会自动归一化到 v3 上传接口。

## 本地验证

PHP 与 WordPress 插件检查：

```bash
composer install
composer run phpstan
composer run phpcs
```

后台管理端：

```bash
cd vite-admin
npm ci
npm run build
```

统一版本、PHP 离线夹具和桌面质量门：

```bash
npm run check:versions
npm run check:fixtures
npm run check:desktop-quality
```

桌面质量门包含 `cargo fmt`、Clippy、Rust 测试，以及两个 Cargo lockfile 的 RustSec 漏洞审计。
首次运行前需要安装审计命令：`cargo install cargo-audit --locked`。

已启动本地 WordPress 站点后，可执行真实迁移演练。该脚本会创建 `RESTORE-E2E-*` 临时资产，验证 dry-run、导入、重复导入预览、冲突 409，并在结束时清理演练数据：

```bash
WP_PATH="/path/to/wordpress" \
bash scripts/verify-local-backup-restore.sh
```

也可以用一次性 Docker 环境完成发布包验收：

```bash
npm run check:docker
```

该命令构建并核对字节一致的 release/submission ZIP 与 submission manifest，在独立 Compose project 中启动 MariaDB 11、WordPress PHP 8.3 和 WP-CLI，安装 release ZIP，运行固定版本的官方 Plugin Check 与真实备份恢复演练。默认不暴露宿主端口；成功或失败都会删除本次容器、网络和数据卷，不会复用或清理其他 Docker 项目。首次运行需要联网拉取镜像和 Plugin Check。

需要验证其他兼容组合时可覆盖镜像或 Plugin Check 版本：

```bash
NPCINK_DOCKER_WORDPRESS_IMAGE="wordpress:php8.3-apache" \
NPCINK_DOCKER_DB_IMAGE="mariadb:11" \
NPCINK_DOCKER_CLI_IMAGE="wordpress:cli-php8.3" \
NPCINK_PLUGIN_CHECK_VERSION="2.0.0" \
npm run check:docker
```

Rust/Tauri 上传器：

```bash
cd ele-rs
npm ci
cargo test
npm run build
```

本地端到端 HMAC 验收需要已安装并启用插件的 WordPress 站点：

```bash
WP_PATH="/path/to/wordpress" \
SITE_URL="https://example.local" \
DEVICE_NOTE="验收设备" \
bash .github/scripts/verify-local-e2e.sh
```

HMAC 验收会先拒绝覆盖身份相同的已有资产；对于本次明确创建的数据，退出时会清理临时授权码、资产、身份、快照和事件，避免默认保留本机硬件信息。终端只显示最小验收摘要，不输出完整硬件响应。

## 发布打包

生成 WordPress 插件 zip：

```bash
cd /path/to/npcink-device-inventory
npm ci --prefix vite-admin
npm run build:release
npm run check:release
```

输出文件：

```text
release/npcink-device-inventory.zip
```

默认发布构建只保留 `release/npcink-device-inventory.zip`。如果需要生成 WordPress.org 提交目录中的同名 zip，显式运行：

```bash
npm run build:submission
npm run check:submission
```

插件包只包含 WordPress 运行文件、语言文件、许可证/README 和 `vite-admin/dist` 构建产物；不会包含 `ele-rs/`、`node_modules`、Rust `target` 或本地发布缓存。

## 组件与许可证

本仓库包含两个独立发布边界：WordPress 插件（GPL-2.0-or-later）和 Rust/Tauri 桌面端（GPL-3.0-or-later）。插件发布 ZIP 只包含 WordPress 插件运行所需文件；桌面端源码与构建制品位于 `ele-rs/`，不随 WordPress.org 插件包发布。根目录的 `LICENSE` 与 `LICENSE.txt` 分别保留 GPLv3 和 GPLv2 文本，用于对应组件及历史发布约定；具体文件的版权和许可证声明以其源码头部、`composer.json` 或 Cargo manifest 为准。

GitHub Actions 的 `Build preview packages` 可生成预览包；推送 `v*` tag 会触发正式 release workflow。
