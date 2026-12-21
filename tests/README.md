# Test Fixtures And Regression Checks

This folder contains lightweight regression checks that can run without a full WordPress browser session.

- `backup-restore-fixtures.php`: JSON backup/restore dry-run and import behavior fixtures.
- `asset-search-fixtures.php`: asset search cost, extended-search guards, and compact list projection (full hardware only when `include_hardware` is set).
- `asset-write-fixtures.php`: atomic batch asset updates, validation, audit, and rollback fixtures.
- `device-upload-boundary-fixtures.php`: observation payload size/shape and signed upload rate-limit fixtures, including depth-16 hardware preservation and depth/node rejection.
- `schema-fixtures.php`: current schema installation, completeness checks, idempotence and failure handling.
- `identity-contract-fixtures.php`: PHP/Rust current hardware identity golden vectors and invalid-signal exclusions.
- `identity-claim-fixtures.php`: atomic identity claim, idempotency, conflict, and failure fixtures.
- `observation-ingest-fixtures.php`: transaction rollback, concurrent identity ownership, and audit failure fixtures.
- `collection-trends-timezone-fixtures.php`: collection-trend local-day windows in Shanghai and DST transitions at midnight in Santiago and Havana.
- `client-tokens-autoload-fixtures.php`: migrates upload secrets out of the autoloaded options blob and keeps later settings writes from copying them back.
- `fixtures/device-observation-demo.json`: synthetic, sanitized hardware observation sample for documentation and parser experiments.

Run the root package scripts for the supported checks:

```bash
npm run check:backup-restore
npm run check:asset-search
npm run check:asset-writes
npm run check:device-upload
npm run check:schema
npm run check:identity
```

### 生命周期、最新指针与分析分页回归

- `npm run check:lifecycle`：默认保留数据、显式卸载清理、重装建表、旧修订残留缺表修复。
- `npm run check:multisite-uninstall`：多站点卸载按站点读取「卸载时删除数据」开关，保留未开启站点的表和选项。
- `npm run check:observation-repository`：最新指针更新失败不可报告观测创建成功，旧观测零行更新仍成功。
- `npm run check:asset-number-retry`：自动生成资产编号在唯一冲突时有界重试，手工指定编号冲突不重试。
- `npm run check:analysis-pagination --prefix vite-admin`：单台电脑对比响应的资产范围、错误数据与取消请求；资产分页的轻量/硬件投影、页大小、超限和无效响应。
- `npm run check:docker`：临时 WordPress/PHP 8.3/MariaDB 环境中的实际 REST 权限、最近两次观测排序及游标、数据库故障回滚、独立连接归档竞态、生命周期、备份恢复、多站点升级，以及多站点按站点卸载开关；结束自动删除测试容器和卷。测试脚本校验站点身份，禁止在正式站点执行 `tests/wordpress-integration.php`。
- PHP 7.4、8.5 fixture 运行已加入 CI；PHPStan 提高到 level 1。独立 fixture 不能替代真实数据库测试。

### 实库趋势、金额和搜索基准

- `npm run check:docker` 另外验证站点日历日的分桶：用 MariaDB 覆盖上海日界和圣地亚哥 DST 起点，再从 CLI 容器经 Apache 发起 REST 请求，验证实际路由按站点时区统计。备份回归通过 JSON 往返后直接比较数据库中的三列 `DECIMAL`，覆盖上界及零金额。
- `NPCINK_DOCKER_SEARCH_BENCHMARK=1 npm run check:docker`：在干净的临时容器内先运行搜索基准，再运行常规集成测试。远程 Docker 可在测试站安装同一 ZIP 后、写入其他资产前，通过 Compose 的 CLI 服务执行 `wp eval-file /workspace/tests/wordpress-asset-search-benchmark.php`。只允许指定测试站且库存表为空；写入 1,500 条合成资产（其中 1,200 条含 32 KiB 硬件快照），结束时事务回滚。
- 基准打印编号、部门、身份、主机名及无匹配查询各 7 次测量的中位数和最大值，并比较同一页 20 条资产的两种 JSON 投影字节数。只测 PHP REST 内部调度和序列化（含数据库查询），不含 HTTP、压缩或浏览器渲染；不是生产延迟，也不设机器相关的时间门限。

### 依赖及跨平台检查

- 管理端、桌面端 npm 全依赖审计（包括开发依赖）以 moderate 为阻断门限，纳入本地总检查、质量 CI 及构建/发布工作流。
- Windows CI 在单元测试后执行 `windows-smoke-test.ps1 -SkipBuild -SkipCargoTest -SkipSubmit -SkipDiagnostics`，校验 Windows/CPU/内存、v2 身份和完整采集；artifact 仅保存步骤摘要。驱动差异、安装及签名自动更新仍需 Windows 实机验收。
- Rust 当前仍有 5 条兼容上游未解决提示，详见 `docs/project-remediation-2026-10-26.md`；不设置忽略规则。

### 事务缓存和主身份回归（2026-10-27）

- 观测仓库 fixture 使用真实内存缓存验证回滚后的 ID 查询不返回幽灵观测。
- 身份 fixture 覆盖主身份 UPDATE 失败与零行幂等更新；上传与管理员写入 fixture 校验提交／回滚后的缓存失效。
- WordPress 集成测试通过独立 MariaDB 连接共享缓存命名空间，在提交前缓存旧快照，提交后检查最新指针和观测／事件总数；另验证主身份更新失败不会新增观测／事件。

### 备份错误与配置重读回归（2026-10-27 续办）

- `check:backup-restore` 模拟 wpdb 查询失败返回空数组／null：四个导出分区必须拒绝假成功，五种恢复查询在预览及事务中失败时必须停止；正常空表仍允许导出。
- `check:docker` 在真实数据库注入导出、预览和导入查重错误，检查错误码，以及后续查询失败时此前资产更新是否已回滚。
- `cargo test --locked --manifest-path ele-rs/src-tauri/Cargo.toml` 包含配置缺失／JSON 损坏测试；Linux 额外覆盖文件授权码连续重读和私有文件权限。所有配置测试仅使用自动清理的临时路径，不接触用户配置或系统凭据。

### 完整硬件采集与详情回归（2026-10-27）

- `npm run check:hardware-audit --prefix vite-admin`：条数/容量组合/真实槽数、未知模块、统一内存、物理盘与卷、全部采集字段、查询失败、0/false、电压 V/mV。
- Rust 采集库覆盖普通上传与完整检查共用路径、所有硬件类别/未知类别保留、macOS DIMM/统一内存、Windows SMBIOS 类型与电压单位、旧快照拒绝。
- `check:docker` 的真实 MariaDB 回归确认深层 platformData、volumes、collection 以及 false/0 不被存储清理截断。此测试必须在隔离站点运行，不能在 device.local 注入测试资产。

### 显存来源回归

- Rust 模拟 8 GiB DXGI 与 32 位 WMI 截断值，校验唯一 PCI 标识匹配、双显卡顺序、重复/软件/无匹配设备，以及来源字段完整上传；桌面缓存拒绝缺少新显存查询的 Windows 旧快照。
- 前端回归校验 Windows 旧显存按精确字节显示为待核实、DXGI 8 GB 正常显示、共享系统内存独立标注，macOS 显存不受旧接口提示影响。
- Windows PowerShell/C# DXGI 执行仍需后续实机验收；本地跨平台单元测试不能替代此项。
