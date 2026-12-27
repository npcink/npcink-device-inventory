# ADR-024：本地 AI 通过只读远程 CLI 查询设备台账

2026-12-21，用户确认本地 CLI 的主要使用者是本地 AI。当前 `wp npcink inventory ...` 是运行在 WordPress 环境中的服务器端 WP-CLI，不能满足“本地 AI 不知道服务器信息”的目标。本决策不删除服务器端 WP-CLI；新增最小远程只读链路。

> 后续实现见 [ADR-025](ADR-025-inventory-query-history.md)：共同事实入口已从 CLI 类移入 `Npcink_Device_Inventory_Query::read()`。当前本机命令使用环境变量，不实现别名管理。

## 边界

- WordPress 插件继续是唯一事实和生命周期来源；现有 `Npcink_Device_Inventory_Cli::read()` 作为 WP-CLI 与远程查询的共同事实入口。
- 插件新增只读 Assistant API，仅映射 `overview collection asset quality changes hardware identity value`，不提供资产写入、合并、删除、备份、令牌管理或身份确认。
- Agent 上传令牌与 AI 查询令牌分离。AI 令牌仅有 `inventory.read` 作用域，可撤销、停用；原文只在创建时显示，服务端只存哈希。
- 本地 `npcink-inventory` CLI 保存站点 URL/别名和本机凭据引用；默认 JSON，stdout 只输出结果，错误输出 stderr 并使用非零退出码。第一版凭据由系统环境变量或受控本地配置提供，钥匙串适配后续再做，不把令牌写入仓库。

## 目标验收

- 未授权、Agent 令牌、停用/错误 AI 令牌均不能读取 Assistant API；只读令牌不能调用现有写接口。
- API 与服务器 WP-CLI 对同一合成数据返回相同 `schemaVersion`、事实字段和分页边界；查询失败不伪装为空。
- 本地 CLI 能调用 HTTPS 站点别名、保留 JSON、正确传递 `asset`、分页和 `identity --reviews` 的只读参数。
- AI 不需知道 SSH、数据库、WordPress 路径或管理员凭据；管理员仍负责所有不可逆操作。

## 暂不做与回退

不开放通用 REST、GraphQL、远程写操作、自动合并、第二套设备判断、Cloud 专用复制。若远程 API 证明无实际调用，停止维护本地 CLI并保留服务器 WP-CLI；若出现泄露或越权，立即停用/撤销 AI 令牌并关闭 Assistant API。实现前后均跑权限、契约、CLI、失败和回滚夹具。

## 第一阶段实现记录

已在 `adebcdd` 后继续实现最小只读远程接口和本地 Node CLI：`bin/npcink-inventory.mjs` 默认 JSON、HTTPS、Bearer 只读令牌，失败写 stderr 并非零退出；插件新增 `/assistant/{view}`、令牌创建/列表/撤销接口；令牌由设置页管理。当前 CLI 首轮使用环境变量注入 URL/令牌以便隔离验证，尚未声称已完成系统钥匙串适配；后续优先用本机密钥存储替换令牌环境变量。

## 3.2.7 后续计划（基线 b8f7382）

按 ADR-025 复用 Query::read，保留 WP-CLI 与完整环境变量对。现有 Node 入口会透传未知参数、跟随重定向，且每次需要外部注入凭据。仅扩展单文件 CLI：一个 macOS 钥匙串条目绑定站点和令牌，资产分页可选自动续查，失败不输出部分结果。无新增表、服务、写接口或云依赖。验收核对参数、实际 GET 次数、错误和站点边界；本机注销不等于站点撤权。异常先在站点停用令牌，再清理本机条目，必要时回退 CLI 到基线。仅有新使用证据再考虑多站点和其他系统凭据适配。

本地实施：单文件 CLI 支持 login/status/logout、严格参数、每次请求 15 秒超时、拒绝重定向与资产列表 --all；Assistant 拒绝未知查询参数。Node 通过临时证书连接本机 HTTPS 合成服务，60 条 3 GET、0 写入，第二页变站、变上界、重复 ID、500 均非零且 stdout 为空；单机未命中与认证失败分开。PHP 夹具、PHPCS、PHPStan 通过。交互隐藏输入用模拟钥匙串核对，未读写实际钥匙串；非 119、生产或并发撤权验收。未改表、后台、上传端与服务器 WP-CLI。
