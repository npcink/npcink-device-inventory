# ADR-023：台账直接勾选，停止维护本地筛选预设及宽度切换

2026-12-21，基线 `28dec85`，独立归档，以下是计划而非验收。接续 ADR-019、022 和 `docs/redundancy-review-2026-11-10.md`。上次保留偏好，本次用户同意以舍弃便利换取减少维护，不假设使用量为零。

- `vite-admin/src/pages/assets/AssetWorkspace.tsx` 更多 → 保存筛选/应用 → `pages/shared/{options,storage}.tsx`。仅用于重放当前已有筛选；同名还会覆盖另一范围的预设。删除预设、名称弹窗和专用存取，保留搜索、普通筛选、导入后清除及工作区标签。旧 `npcink-device-inventory.savedFilters` 和 `npcink-device-inventory.assetLayoutMode` 不读取、不清理。
- 更多 → 紧凑/舒展 → `shared/assets.tsx` 类型、storage 和 App.css 的 1100px 限宽。固定原默认自适应宽度。`AssetCard.tsx` 的独立 compact 属性无调用，连同专用样式移除。保留硬件卡片和多列台账，前者展示硬件摘要，后者支持横向对照；自定义资产仍有单独字段和创建入口。
- 更多 → 批量模式 → 卡片/行点击在打开与选择间切换。改为勾选框直接选择，正文始终打开，非空时展示批量动作，限当前页，保留全选、取消、修改、导出、归档确认及服务端权限。检查相同归档提示的复用。不改变 REST、CLI 或备份格式。`backup-management.tsx` 已默认全选；Backup Export Service 有 50 MiB 和区段行数限制，去掉分区可能让超限时无法单独取小区段，保留。
- 验证：查残留和调用方，构建和夹具，PC 检查两视图、键盘、详情、旧偏好、切换范围、归档取消、读取失败、导入导出；复核存储及身份、上传、CLI、备份边界。无生产执行证据不删索引或历史，不部署。回退在独立分支 revert 实施提交并重建。仅在重复筛选有实际高频成本、宽屏可读性问题或误选证据出现时重开相应设计。
