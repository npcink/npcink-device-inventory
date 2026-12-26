# ADR-025 共享只读查询与资产历史

实施前归档，基线 `a919267`，承接 ADR-019、021–024。以下是获准的计划，并非验收。原版通过 `git show a919267:<路径>` 核对。

1. `npcink-device-inventory.php` 仅 WP-CLI 分支加载 `includes/v3/*cli.php`，但 `rest/*assistant-controller.php` 直接调用其 read。REST 单独加载时不可调用。两入口改调同一查询服务，退出 CLI 内的查询实现，保留各自授权、错误与输出契约、八种查询、Facts 和原仓库。`*assistant-auth.php` 写入失败仍报告已停用，卸载遗漏。复用可靠保存方式，验证失败、撤销、站点隔离和卸载；不混用上传凭据，不扩大权限。
2. `vite-admin/src/pages/assets/{DetailDrawer,CustomAssetDetail}.tsx` 取最近 30 条再由 `shared/events.tsx` 过滤，漏掉没有旧字段的采集、复核及更早手工记录。自动搜索按钮重复设置自身。替换为 `events/ChangeWorkspace` 全站和单机共用，扩展 Assets Controller → Event Repository 过滤后分页，admin 属人工。替代验过后退出两套专用表格、搜索、样式和独立查询实现。保留历史字段与备份、原 REST、人工新增权限、技术信息下钻、硬件对比、导出及错误重试，不重写事件、不由观测补造事件。
3. AssetWorkspace 收起低频筛选；SettingsWorkspace 区分设备接入、AI 授权与危险操作；`ele-rs/src/main.ts` 配置成功后按需展开操作，保留导入、验证、清除、完整排障、隐私提示和上传回执。`App.css` 未命中 name-blur/radio-stack，inventoryTime 的 inventoryDay 仅测试调用，先以现行格式化路径验证跨日再清除。未实测预载性能不退役；不动历史迁移、协议、数据表或发布物。

验证：合成失败、授权、撤销、分页及两入口一致；超过 30 条混合事件、历史值、空与失败、手工新增、归档只读、设置及上传交互、构建与 PC 检查。回退按逆序 revert 实施提交并重建配套前端，保留数据和授权状态，不能回退到错误报告撤销成功的版本对外服务。仅在实际调用者、历史可读性或高频操作出现可复现缺口时重开原路径设计。
