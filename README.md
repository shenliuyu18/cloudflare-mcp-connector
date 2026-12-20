# Cloudflare MCP Connector

[![CI](https://github.com/shenliuyu18/cloudflare-mcp-connector/actions/workflows/ci.yml/badge.svg)](https://github.com/shenliuyu18/cloudflare-mcp-connector/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](#许可证)

**给本地 coding agent 用的 Cloudflare MCP 连接器**：103 个全域语义工具（DNS、Workers、Pages、KV、R2、D1、Page Rules、Rulesets/WAF、Queues、Tunnels、Load Balancer、SSL、Email Routing、Turnstile、账号管理）+ 任意 Cloudflare API v4 透传。Node.js 零第三方依赖，stdio + HTTP/SSE 双传输，OAuth 授权登录免配置。

- [特性](#特性)
- [快速开始](#快速开始)
- [使用说明](#使用说明)
- [工具一览](#工具一览)
- [配置](#配置)
- [安全说明](#安全说明)
- [开发与测试](#开发与测试)
- [项目结构](#项目结构)
- [常见问题](#常见问题)
- [许可证](#许可证)

## 特性

- **103 个工具**（`cf_` 前缀，49 只读 / 54 写），四注解（readOnly / destructive / idempotent / openWorld）齐全；另有 `cf_api` 任意 API v4 透传与 `cf_graphql` Analytics 查询兜底。
- **OAuth 授权登录（推荐，免配置）**：`cf_login_oauth` 打开浏览器授权（Authorization Code + PKCE，public client 无 secret），默认 54 个 scope 覆盖全部工具域；token 加密存本地、过期自动续期、登出自动撤销。
- **API Token 登录（备选）**：`cf_login_token` 验证后 AES-256-GCM 加密存本地，不落明文；或环境变量 `CLOUDFLARE_API_TOKEN` 直接注入。
- **双传输**：stdio（默认）与 Streamable HTTP `/mcp` + Legacy SSE `/sse`；HTTP 强制 Bearer token、Host/Origin 回环白名单。
- **工具集过滤 / 只读 / Lockdown**：`CLOUDFLARE_TOOLSETS`、`CLOUDFLARE_EXCLUDE_TOOLS`、`CLOUDFLARE_READ_ONLY`、`CLOUDFLARE_LOCKDOWN`。
- **安全**：API host 锁定 `api.cloudflare.com`、不跟随带凭证重定向、输出递归脱敏、Worker Secret 只列名字不回值（两个明文例外见[安全说明](#安全说明)）。

## 快速开始

### 1. 获取代码

要求 Node.js ≥ 18，零第三方依赖，无需 `npm install`：

```bash
git clone https://github.com/shenliuyu18/cloudflare-mcp-connector.git
cd cloudflare-mcp-connector
node --version   # 需要 >= 18
```

### 2. 接入 MCP 客户端（stdio）

在 MCP 客户端配置里加（路径换成克隆目录的绝对路径；Windows 注意转义反斜杠）：

```json
{
  "mcpServers": {
    "cloudflare": {
      "command": "node",
      "args": ["/absolute/path/to/cloudflare-mcp-connector/index.js"]
    }
  }
}
```

VS Code（`.vscode/mcp.json`）用 `servers` 键：

```json
{
  "servers": {
    "cloudflare": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/cloudflare-mcp-connector/index.js"]
    }
  }
}
```

### 3. 登录并验证

让 agent 调用 `cf_login_oauth`：浏览器会打开 Cloudflare 授权页，点同意即完成登录（回调 `http://127.0.0.1:8787/callback`，需该端口空闲），无需创建任何 Token。access_token 过期自动用 refresh_token 续期。完成后调用 `cf_status` 确认登录状态，再试一句：

```
列出我账号下的 Zone 和 Workers
```

备选登录：`cf_login_token` 传入 API Token（权限勾选见[使用说明](#创建-api-token备选方式权限说明)），或在 MCP 配置 `env` 里设 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`。

### HTTP / SSE 传输（可选）

```bash
CLOUDFLARE_MCP_TRANSPORT=http CLOUDFLARE_MCP_HTTP_PORT=8789 \
CLOUDFLARE_MCP_HTTP_TOKEN=your-fixed-token node index.js
# 客户端连 http://127.0.0.1:8789/mcp，请求带 Authorization: Bearer your-fixed-token
```

未设 `CLOUDFLARE_MCP_HTTP_TOKEN` 时自动生成随机令牌并打印到 stderr。默认只监听 `127.0.0.1:8789`；`CLOUDFLARE_MCP_TRANSPORT` 取值 `stdio`（默认）/ `http` / `both`。健康检查：`GET /health`。

## 使用说明

### OAuth 说明

内置 public OAuth client（PKCE，无 secret），任何 Cloudflare 用户都可授权。可用环境变量覆盖：`CLOUDFLARE_OAUTH_CLIENT_ID`（自建 client）、`CLOUDFLARE_OAUTH_SCOPES`（空格分隔的 scope id 列表，整体覆盖默认 53 个 required scope + `offline_access`，共 54 个，覆盖全部工具域）。Scope id 为点分 kebab 格式（如 `zone.read`、`dns.write`、`d1.write`）；若授权页报 scope 无效，以官方 List OAuth scopes 接口（`GET /client/v4/oauth/scopes`）返回的 id 为准，用 `CLOUDFLARE_OAUTH_SCOPES` 修正。`cf_logout` 会调 revoke 端点撤销 OAuth token。

注意：Cache Rules、Billing Read、API Tokens Read 在 Cloudflare OAuth 后台无对应 scope、未注册（强行加入会报 `invalid_scope`），因此 `cf_cache_ruleset_get` 与 `cf_ruleset_update` 的 cache phase、`cf_account_subscription_get`、`cf_user_tokens_list` 在 **OAuth 登录下可能返回 403**；这几个工具用 API Token 登录（token 具备相应权限时）可用。

### 创建 API Token（备选方式，权限说明）

Cloudflare Dashboard → 右上角头像 → My Profile → API Tokens → Create Token → Custom token。按需勾选（全套工具对应）：

| 权限 | 级别 | 对应工具 |
|---|---|---|
| Zone → DNS | Edit | cf_dns_* |
| Zone → Zone Settings | Edit | cf_zone_settings_* |
| Zone → Zone | Read | cf_list_zones / cf_get_zone |
| Zone → Workers Routes | Edit | cf_worker_route_* |
| Account → Workers Scripts | Edit | cf_worker_*（含 secrets） |
| Account → Workers KV Storage | Edit | cf_kv_* |
| Account → Cloudflare Pages | Edit | cf_pages_* |
| Account → Workers R2 Storage | Edit | cf_r2_* |
| Account → Account Settings | Read | cf_list_accounts |
| Account → D1 | Edit | cf_d1_* |
| Account → Queues | Edit | cf_queue* |
| Account → Cloudflare Tunnel | Edit | cf_tunnel* |
| Account → Load Balancing | Edit | cf_load_balancer*, cf_pools_list |
| Zone → SSL/TLS | Edit | cf_ssl_certificate_packs_list |
| Zone → Email Routing | Edit | cf_email_routing_* |
| Account → Turnstile | Edit | cf_turnstile_* |
| Zone → Cache Purge | Purge | cf_zone_purge_cache |
| Zone → Page Rules | Edit | cf_page_rule* |
| Zone → WAF / Rulesets | Edit | cf_ruleset*, cf_waf_entrypoint_get, cf_cache_ruleset_get |
| Account → Account Settings / Analytics | Read | cf_account_*, cf_user_*, cf_graphql |

Account Resources 选你的账号；Zone Resources 选 All zones 或指定域名。只想只读观察时全部选 Read 并开 `CLOUDFLARE_READ_ONLY=1`。建议给 Token 设最小权限 + IP 白名单 + 有效期。

### 常用场景示例

直接用自然语言让 agent 调用即可，例如：

- 「给 example.com 加一条 A 记录指向 1.2.3.4，开启代理」（走 `cf_dns_create`）
- 「把这个目录部署到 Pages 项目 xxx」（走 `cf_pages_deploy` 直接上传，文件数上限 2000、总大小上限 100 MB；`branch` 省略时用项目 `production_branch`）
- 「更新 Worker xxx 的代码，保留现有 KV 绑定」（走 `cf_worker_deploy` + `keep_bindings`；⚠️ 未传 bindings 时按空绑定部署，可能清掉原绑定）
- 「清一下 example.com 的缓存」（走 `cf_zone_purge_cache`）
- 「查 D1 数据库 xxx 里 users 表的行数」（走 `cf_d1_query`，支持 params 参数化）

删除类工具（删 Zone / DNS / Worker / Pages 项目 / KV / R2 / D1 等）标 `destructiveHint` 且多为不可恢复，agent 执行前应与你确认目标。

## 工具一览

共 103 个工具（49 只读 / 54 写），按工具集（toolset）分类。只读模式下只暴露只读工具；Lockdown 额外排除返回 secret 明文的 `cf_turnstile_widget_get`。每个工具的完整参数见其 `inputSchema`（客户端 `tools/list` 可见）。

| 工具集 | 数量 | 工具集 | 数量 |
| --- | ---: | --- | ---: |
| `context` 登录与状态 | 4 | `r2` R2 对象存储 | 8 |
| `core` 通用透传 | 2 | `d1` D1 数据库 | 5 |
| `accounts` 账号管理 | 7 | `pagerules` Page Rules | 3 |
| `zones` Zone | 7 | `rulesets` Rulesets / WAF | 5 |
| `dns` DNS | 7 | `queues` Queues | 3 |
| `workers` Workers | 16 | `tunnels` Tunnels | 3 |
| `pages` Pages | 13 | `loadbalancers` Load Balancer | 5 |
| `kv` KV | 7 | `ssl` SSL/TLS | 1 |
| `emailrouting` Email Routing | 3 | `turnstile` Turnstile | 4 |

### context（4 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_status` | 是 | 查看登录状态：登录方式、默认账号、可见账号、OAuth token 有效期、只读/Lockdown 模式 |
| `cf_login_oauth` | 否 | OAuth 授权登录（推荐）：浏览器同意后自动拿 token、加密存本地、过期自动续期 |
| `cf_login_token` | 否 | 用 Cloudflare API Token 登录：验证 token、记录可见账号，token AES-256-GCM 加密存本地（不落明文） |
| `cf_logout` | 否 | 删除本地凭证；OAuth 会先 revoke 撤销（环境变量不受影响） |

### core（2 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_api` | 否 | 通用逃生口：调用任意 Cloudflare API v4 路径（host 锁定 api.cloudflare.com） |
| `cf_graphql` | 否 | GraphQL Analytics（保守标非只读，Lockdown/只读模式下不可用） |

### accounts（7 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_list_accounts` | 是 | 列出当前 token 可见的 Cloudflare 账号 |
| `cf_account_members_list` | 是 | 列出账号成员 |
| `cf_account_roles_list` | 是 | 列出账号角色 |
| `cf_account_subscription_get` | 是 | 查看账号订阅 |
| `cf_account_audit_logs_list` | 是 | 列出审计日志 |
| `cf_user_tokens_list` | 是 | 列出用户 API Token |
| `cf_user_token_verify` | 是 | 验证当前 API Token（仅 API Token 登录适用；OAuth 用 cf_status verify） |

### zones（7 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_list_zones` | 是 | 列出 Zone（域名），可按 name/status/account_id 过滤 |
| `cf_get_zone` | 是 | 查看单个 Zone 详情 |
| `cf_zone_settings_get` | 是 | 读取 Zone 全部设置（SSL 模式、Always Use HTTPS、HSTS、最低 TLS 等） |
| `cf_zone_settings_update` | 否 | 更新 Zone 设置 |
| `cf_zone_purge_cache` | 否 | 清除 Zone 缓存（purge_everything，或按 files/tags/hosts/prefixes 定向） |
| `cf_zone_create` | 否 | 创建 Zone（添加域名） |
| `cf_zone_delete` | 否 | 删除 Zone |

### dns（7 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_dns_list` | 是 | 列出 Zone 的 DNS 记录，可按 type/name/content 过滤 |
| `cf_dns_create` | 否 | 创建 DNS 记录 |
| `cf_dns_update` | 否 | 更新 DNS 记录（PATCH，只传要改的字段；overwrite=true 时 PUT 全量替换） |
| `cf_dns_delete` | 否 | 删除 DNS 记录 |
| `cf_dns_batch` | 否 | 批量变更 DNS 记录（一次请求组合 deletes/patches/posts/puts） |
| `cf_dns_record_get` | 是 | 查看单条 DNS 记录 |
| `cf_dns_export` | 是 | 导出 BIND 区域文件 |

### workers（16 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_workers_list` | 是 | 列出账号下全部 Worker 脚本 |
| `cf_worker_get_script` | 是 | 读取 Worker 脚本源码（模块脚本返回 multipart 原文，可能较长会被截断） |
| `cf_worker_deploy` | 否 | 部署/更新 Worker 脚本 |
| `cf_worker_delete` | 否 | 删除 Worker 脚本（force=true 时连带删除其路由/域名绑定关系） |
| `cf_worker_routes_list` | 是 | 列出 Zone 的 Workers Routes |
| `cf_worker_route_create` | 否 | 为 Zone 创建 Workers Route（pattern 如 example.com/api/*，script 为 Worker 名） |
| `cf_worker_route_delete` | 否 | 删除 Workers Route |
| `cf_worker_domains_list` | 是 | 列出账号下 Worker 自定义域名绑定，可按 hostname/service 过滤 |
| `cf_worker_secrets_list` | 是 | 列出 Worker 的 Secret 名字（只返回名字，永不返回值） |
| `cf_worker_secret_put` | 否 | 设置/更新 Worker Secret（值只发往 Cloudflare，不回显、不落本地） |
| `cf_worker_secret_delete` | 否 | 删除 Worker Secret |
| `cf_worker_subdomain_get` | 是 | 查看 Workers 子域 |
| `cf_worker_schedules_get` | 是 | 查看 Worker Cron 触发器 |
| `cf_worker_schedules_update` | 否 | 更新 Worker Cron 触发器 |
| `cf_worker_subdomain_update` | 否 | 设置 Workers 子域 |
| `cf_durable_objects_list` | 是 | 列出 Durable Objects 命名空间 |

### pages（13 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_pages_list` | 是 | 列出账号下全部 Pages 项目 |
| `cf_pages_get` | 是 | 查看 Pages 项目详情（含 deployment_configs 绑定名与环境变量名；变量值脱敏） |
| `cf_pages_deployments_list` | 是 | 列出 Pages 项目的部署记录 |
| `cf_pages_domains_list` | 是 | 列出 Pages 项目绑定的自定义域名 |
| `cf_pages_domain_add` | 否 | 给 Pages 项目绑定自定义域名（DNS 记录需另行指向项目 subdomain） |
| `cf_pages_domain_delete` | 否 | 解绑 Pages 项目的自定义域名 |
| `cf_pages_env_vars_get` | 是 | 读取 Pages 项目环境变量（production 默认） |
| `cf_pages_env_vars_update` | 否 | 更新 Pages 项目环境变量（合并写入：env_vars 为 {NAME:{type:"plain_text"|"secret_text",value:"..."}}，传 null 删除该变量） |
| `cf_pages_project_create` | 否 | 创建 Pages 项目 |
| `cf_pages_project_delete` | 否 | 删除 Pages 项目（连同部署与域名，不可恢复） |
| `cf_pages_deployment_retry` | 否 | 重试一次 Pages 部署 |
| `cf_pages_deployment_delete` | 否 | 删除一次 Pages 部署 |
| `cf_pages_deploy` | 否 | 直接上传静态资源部署（Direct Upload，files {路径:内容} 或 [{path,content}]；branch 省略时用项目 production_branch） |

### kv（7 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_kv_namespaces_list` | 是 | 列出 KV 命名空间 |
| `cf_kv_namespace_create` | 否 | 创建 KV 命名空间 |
| `cf_kv_namespace_delete` | 否 | 删除 KV 命名空间（其中全部键值一并删除，不可恢复） |
| `cf_kv_keys_list` | 是 | 列出 KV 命名空间中的键（可 prefix 过滤，cursor 分页） |
| `cf_kv_get` | 是 | 读取 KV 键值（文本返回；二进制内容会乱码，大文件请用 cf_api 自行处理） |
| `cf_kv_put` | 否 | 写入 KV 键值 |
| `cf_kv_delete` | 否 | 删除 KV 键 |

### r2（8 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_r2_buckets_list` | 是 | 列出 R2 存储桶 |
| `cf_r2_bucket_create` | 否 | 创建 R2 存储桶（location_hint 如 APAC/ENAM/WEUR，可选） |
| `cf_r2_bucket_delete` | 否 | 删除 R2 存储桶（须为空桶） |
| `cf_r2_objects_list` | 是 | 列出 R2 桶内对象（prefix/delimiter/cursor 分页，per_page 默认 100） |
| `cf_r2_object_get` | 是 | 读取 R2 对象（文本返回；二进制以 base64 返回并标 encoding） |
| `cf_r2_object_put` | 否 | 写入 R2 对象 |
| `cf_r2_object_delete` | 否 | 删除 R2 对象 |
| `cf_r2_objects_delete` | 否 | 批量删除 R2 对象（一次最多 1000 个 key） |

### d1（5 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_d1_databases_list` | 是 | 列出 D1 数据库 |
| `cf_d1_database_get` | 是 | 查看 D1 数据库详情 |
| `cf_d1_database_create` | 否 | 创建 D1 数据库 |
| `cf_d1_database_delete` | 否 | 删除 D1 数据库（不可恢复） |
| `cf_d1_query` | 否 | 执行 SQL（支持 params 参数化） |

### pagerules（3 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_page_rules_list` | 是 | 列出 Page Rules |
| `cf_page_rule_create` | 否 | 创建 Page Rule |
| `cf_page_rule_delete` | 否 | 删除 Page Rule |

### rulesets（5 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_rulesets_list` | 是 | 列出 Zone 的 Rulesets（WAF/转换/缓存） |
| `cf_ruleset_get` | 是 | 查看 Ruleset |
| `cf_ruleset_update` | 否 | 更新 Ruleset 规则（整体替换） |
| `cf_waf_entrypoint_get` | 是 | 读取 WAF 自定义规则入口规则集 |
| `cf_cache_ruleset_get` | 是 | 读取 Cache Rules 入口规则集 |

### queues（3 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_queues_list` | 是 | 列出 Queues |
| `cf_queue_create` | 否 | 创建 Queue |
| `cf_queue_delete` | 否 | 删除 Queue |

### tunnels（3 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_tunnels_list` | 是 | 列出 Cloudflare Tunnel |
| `cf_tunnel_create` | 否 | 创建 Tunnel（返回 token 明文，供配置 cloudflared；脱敏白名单放行） |
| `cf_tunnel_delete` | 否 | 删除 Tunnel |

### loadbalancers（5 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_pools_list` | 是 | 列出 Load Balancer 池 |
| `cf_load_balancers_list` | 是 | 列出 Zone 的 Load Balancer |
| `cf_load_balancer_get` | 是 | 查看单个 Load Balancer |
| `cf_load_balancer_create` | 否 | 创建 Load Balancer |
| `cf_load_balancer_delete` | 否 | 删除 Load Balancer |

### ssl（1 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_ssl_certificate_packs_list` | 是 | 列出 SSL/TLS 证书包 |

### emailrouting（3 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_email_routing_rules_list` | 是 | 列出 Email Routing 规则 |
| `cf_email_routing_rule_create` | 否 | 创建 Email Routing 规则 |
| `cf_email_routing_rule_delete` | 否 | 删除 Email Routing 规则 |

### turnstile（4 个）
| 工具 | 只读 | 说明 |
|---|---|---|
| `cf_turnstile_widgets_list` | 是 | 列出 Turnstile 小部件 |
| `cf_turnstile_widget_get` | 是 | 查看 Turnstile 小部件详情（含 secret 明文；Lockdown 下不暴露） |
| `cf_turnstile_widget_create` | 否 | 创建 Turnstile 小部件（返回 secret 明文） |
| `cf_turnstile_widget_delete` | 否 | 删除 Turnstile 小部件 |

## 配置

数据目录默认 `~/.codearts/mcp/cloudflare-connector`（可用 `CLOUDFLARE_CONNECTOR_DIR` 改）：`auth.json` 为 AES-256-GCM 加密凭证（`0600`），`auth.salt` 为本机随机盐，`config.json` 为非凭证配置。

| 环境变量 | 说明 |
|---|---|
| `CLOUDFLARE_API_TOKEN` | API Token（优先于本地加密存储，CI / 多客户端推荐） |
| `CLOUDFLARE_ACCOUNT_ID` | 默认账号 ID |
| `CLOUDFLARE_CONNECTOR_DIR` | 数据目录（默认 `~/.codearts/mcp/cloudflare-connector`） |
| `CLOUDFLARE_OAUTH_CLIENT_ID` | 自建 OAuth client ID（默认用内置 public client） |
| `CLOUDFLARE_OAUTH_SCOPES` | 覆盖默认 54 个 OAuth scope（空格分隔） |
| `CLOUDFLARE_TOOLSETS` | 只启用这些工具集（context/core/accounts/zones/dns/workers/pages/kv/r2/d1/pagerules/rulesets/queues/tunnels/loadbalancers/ssl/emailrouting/turnstile） |
| `CLOUDFLARE_EXCLUDE_TOOLS` | 排除指定工具名（逗号分隔） |
| `CLOUDFLARE_READ_ONLY` | 只读模式：只暴露只读工具 |
| `CLOUDFLARE_LOCKDOWN` | Lockdown：只暴露只读工具（减去返回 secret 的 cf_turnstile_widget_get），cf_api/cf_graphql 不暴露 |
| `CLOUDFLARE_MCP_TRANSPORT` | `stdio`（默认）/ `http` / `both` |
| `CLOUDFLARE_MCP_HTTP_HOST` / `CLOUDFLARE_MCP_HTTP_PORT` / `CLOUDFLARE_MCP_HTTP_TOKEN` | HTTP 绑定与访问令牌（默认 127.0.0.1:8789；未设 token 时自动生成并打印到 stderr） |
| `CLOUDFLARE_MCP_SERVER_NAME` | 自定义 `serverInfo.name` |
| `CLOUDFLARE_STRUCTURED_CONTENT` | `0`/`false`/`no`/`off` 时只返回文本、不返回 `structuredContent`（兼容严格客户端） |
| `CLOUDFLARE_API_BASE` | 覆盖 API 基础地址（仅允许 `api.cloudflare.com`，localhost 仅供测试 mock；一般不用设） |

示例（只读 + 精简工具集）：

```json
{
  "mcpServers": {
    "cloudflare": {
      "command": "node",
      "args": ["/absolute/path/to/cloudflare-mcp-connector/index.js"],
      "env": { "CLOUDFLARE_READ_ONLY": "1", "CLOUDFLARE_TOOLSETS": "zones,dns,workers,pages" }
    }
  }
}
```

## 安全说明

- Token 以 AES-256-GCM 加密存 `auth.json`（0600），密钥由 scrypt(主机名|用户名, 随机盐) 派生。**这是防随手翻看，不是防数据目录整体泄露**——拿到整个数据目录的人能解密。要更强保护请用环境变量注入并配合系统钥匙串，或给 Token 设最小权限 + IP 白名单 + 有效期。
- Token 只发往 `api.cloudflare.com`；`cf_api` 路径做白名单校验（禁绝对 URL/`..`/协议），无法把凭证带去别的 host；重定向拒绝跟随。
- HTTP 模式强制 Bearer token（timingSafeEqual），回环绑定时校验 Host 防 DNS rebinding，Origin 仅回环，CORS 不全开。
- `cf_worker_secrets_list` 只返回名字；Pages secret 环境变量不回显；工具输出默认递归脱敏 token/secret/password 等字段。两个例外（脱敏白名单，仅顶层字段放行、嵌套同名字段仍脱敏）：`cf_tunnel_create` 返回的 `token` 与 `cf_turnstile_widget_get/create` 返回的 `secret` 是用户配置 cloudflared / 网站验证必须拿到的凭证，明文返回——请勿把含这些值的对话外泄。`cf_api` 调用 tokens 路径（如创建 API token）时，返回的 `result.value` 明文会被脱敏；其他路径的 `value`（KV 值、DNS/Zone 设置值等普通数据）不脱敏，以免误伤。
- Lockdown 定位是防提示注入驱动**写**操作：它仍暴露只读工具，其中含敏感只读信息，如 `cf_account_members_list`（成员邮箱与角色）、`cf_account_audit_logs_list`（审计日志）、`cf_dns_export`（整区 DNS 导出）、`cf_user_tokens_list`（token 元信息）。唯一被 Lockdown 额外排除的只读工具是返回 secret 明文的 `cf_turnstile_widget_get`（暴露层与调用层都拦）；`cf_graphql` 因保守标为非只读，Lockdown/只读模式下不可用。若连敏感只读信息也不想暴露，请再配合 `CLOUDFLARE_EXCLUDE_TOOLS` 排除上述工具。
- 删除类工具标 `destructiveHint`；agent 应在执行前与用户确认目标。`cf_worker_deploy` 覆盖现有脚本，未传 bindings 时按空绑定部署，可能清掉原绑定——改现有 Worker 前先确认绑定（`keep_bindings` 可保留指定类型）。

## 开发与测试

零依赖，克隆后直接跑测试（mock Cloudflare API，不打真实接口）：

```bash
npm test   # e2e / oauth / http / security / lockdown 五套（test/mock.js 为共用 mock）
```

CI（GitHub Actions，Node 22）在 push 到 `main` 与 PR 时自动运行同一套测试。设计取舍见 [`DESIGN.md`](DESIGN.md)。

## 项目结构

```
index.js            入口：MCP 协议分发 + stdio / HTTP·SSE 传输
lib/config.js       数据目录、API 基础地址与配置存取
lib/auth.js         凭证加密存取（AES-256-GCM）
lib/oauth.js        OAuth 登录（PKCE、54 个默认 scope、续期与撤销）
lib/api.js          Cloudflare API v4 请求
lib/tools/          103 个工具定义（按领域分文件）与工具集注册表
lib/security.js     只读/Lockdown、脱敏与路径校验
lib/util.js         通用工具函数
test/               测试套件（五套 + mock）
DESIGN.md           设计说明
```

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 调用工具报未登录 | 先调用 `cf_login_oauth`（免配置）或 `cf_login_token`；或设置 `CLOUDFLARE_API_TOKEN` 环境变量 |
| OAuth 授权后没反应 | 确认本机 `127.0.0.1:8787` 未被占用（回调端口固定 8787）；超时后重新调用 `cf_login_oauth` |
| OAuth 登录下个别工具 403 | Cache Rules / 订阅 / 用户 Token 等无对应 OAuth scope，见 [OAuth 说明](#oauth-说明)；改用 API Token 登录 |
| 授权页报 `invalid_scope` | 用官方 `GET /client/v4/oauth/scopes` 核对 scope id，经 `CLOUDFLARE_OAUTH_SCOPES` 覆盖修正 |
| `cf_worker_deploy` 后绑定没了 | 未传 bindings 时按空绑定部署；改现有 Worker 时传 `bindings` 或 `keep_bindings` 保留 |
| 客户端报 structuredContent 校验错误 | 设置 `CLOUDFLARE_STRUCTURED_CONTENT=0` 退回纯文本结果 |
| 换了机器 / 令牌解密失败 | `auth.json` 与机器绑定无法解密，删除数据目录后重新登录 |

## 许可证

[MIT](LICENSE)
