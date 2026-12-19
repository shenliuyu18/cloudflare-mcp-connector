# Cloudflare MCP 连接器 — 设计说明

## 目标
给本地 coding agent 用的 Cloudflare MCP 连接器，形态与作者的 github-mcp-connector 一致：
Node.js 零第三方依赖、stdio + HTTP/SSE 双传输、JSON-RPC MCP 协议。

## 架构
- `index.js`：传输层（stdio NDJSON / Content-Length、Streamable HTTP `/mcp`、Legacy SSE `/sse`+`/messages`、`/health`）与 JSON-RPC 分发。
- `lib/config.js`：数据目录 `~/.codearts/mcp/cloudflare-connector`（可用 `CLOUDFLARE_CONNECTOR_DIR` 覆盖），config.json 读写（0600、O_EXCL 临时文件防符号链接）。
- `lib/oauth.js`：OAuth 授权登录（Authorization Code + PKCE S256，public client 无 secret，内置 client_id 可用 `CLOUDFLARE_OAUTH_CLIENT_ID` 覆盖）。本地 127.0.0.1:8787 回调、state timingSafeEqual 校验、5 分钟超时；access_token 过期（提前 60 秒）用 refresh_token 自动刷新并回写加密 config；cf_logout 调 revoke 端点。Scope id 点分 kebab 格式，默认 53 required + offline_access（共 54，覆盖全部工具域；原 31 个经真实授权端点探测放行，新增 22 个已在后台注册），可用 `CLOUDFLARE_OAUTH_SCOPES` 覆盖。Cache Rules / Billing / API Tokens 后台无 OAuth scope 未注册，相关工具 OAuth 下可能 403（README 已注明）。
- `lib/auth.js`：凭证（OAuth token / API Token）以 AES-256-GCM 加密存 auth.json；密钥由 scrypt(主机名|用户名|固定串, 随机盐) 派生，盐单独存 auth.salt（0600）。与 GitHub 连接器同一方案：防随手翻看，不防数据目录整体泄露（README 明示）。环境变量 `CLOUDFLARE_API_TOKEN` 优先于本地文件。
- `lib/api.js`：CF API v4 客户端。host 锁定 `api.cloudflare.com`（`CLOUDFLARE_API_BASE` 仅供测试 mock，生产勿改）；路径参数统一 encodeURIComponent；响应信封 {success,errors,result,result_info} 解包，失败抛带 CF 错误码的 UserError；支持 JSON / 文本 / 二进制 / multipart（Worker 上传）/ 原始 body（KV、R2 对象）。
- `lib/tools/`：按域拆分（core/zones/dns/workers/pages/kv/r2/d1/pagerules/rulesets/queues/tunnels/loadbalancers/ssl/emailrouting/turnstile/workerscron/accountadmin）；`index.js` 注册表集中维护 toolset/readOnly/destructive/idempotent 元数据，decorate() 生成四注解；META 另有 revealSecret（脱敏白名单字段）与 lockdownExclude 标记；支持 `CLOUDFLARE_TOOLSETS`、`CLOUDFLARE_EXCLUDE_TOOLS`、`CLOUDFLARE_READ_ONLY` 过滤。
- `lib/security.js`：参数校验（ID/名称/路径）、cf_api 路径白名单校验（必须以 / 开头、禁 `..`、禁绝对 URL、禁换行）、输出脱敏（递归抹掉 token/secret/password 字段值；revealSecret 仅顶层放行 tunnel token / turnstile secret；value 仅 cf_api tokens 路径脱敏，避免误伤 KV/DNS 等普通 value）。
- Lockdown（`CLOUDFLARE_LOCKDOWN=1`）：只暴露只读工具（减 lockdownExclude 的 cf_turnstile_widget_get，暴露层与调用层都拦）且调用层拦截写工具；cf_api/cf_graphql 非只读不暴露。语义：把连接器锁成纯观察，防提示注入驱动写操作；敏感只读信息（成员/审计日志/DNS 导出）仍暴露，README 已明示。

## 安全标准（对齐 GitHub 连接器审计结论）
1. HTTP 模式强制 Bearer token（未配置自动生成并打印到 stderr），timingSafeEqual 比较。
2. 回环绑定时 Host 白名单（localhost/127.0.0.1/::1）防 DNS rebinding；Origin 仅回环，CORS 不全开。
3. Token 只发往 api.cloudflare.com；cf_api 无法改 host；重定向不跟随带凭证请求（fetch redirect: manual，3xx 报错）。
4. 工具注解四 hint 齐全且为布尔；删除/覆盖类标 destructiveHint。
5. cf_worker_secrets_list 只返回名字；任何工具输出不回显已存 token。
6. 请求体/响应大小上限；批量 JSON-RPC 上限 50、并发 8。

## 工具（103 个，cf_ 前缀）
context: cf_status, cf_login_oauth, cf_login_token, cf_logout
accounts/zones: cf_list_accounts, cf_list_zones, cf_get_zone, cf_zone_settings_get, cf_zone_settings_update, cf_zone_purge_cache, cf_zone_create, cf_zone_delete, cf_account_members_list, cf_account_roles_list, cf_account_subscription_get, cf_account_audit_logs_list, cf_user_tokens_list, cf_user_token_verify
dns: cf_dns_list, cf_dns_create, cf_dns_update, cf_dns_delete, cf_dns_batch, cf_dns_record_get, cf_dns_export
workers: cf_workers_list, cf_worker_get_script, cf_worker_deploy, cf_worker_delete, cf_worker_routes_list, cf_worker_route_create, cf_worker_route_delete, cf_worker_domains_list, cf_worker_secrets_list, cf_worker_secret_put, cf_worker_secret_delete, cf_worker_subdomain_get, cf_worker_schedules_get, cf_worker_schedules_update, cf_worker_subdomain_update, cf_durable_objects_list
pages: cf_pages_list, cf_pages_get, cf_pages_deployments_list, cf_pages_domains_list, cf_pages_domain_add, cf_pages_domain_delete, cf_pages_env_vars_get, cf_pages_env_vars_update, cf_pages_project_create, cf_pages_project_delete, cf_pages_deployment_retry, cf_pages_deployment_delete, cf_pages_deploy
kv: cf_kv_namespaces_list, cf_kv_namespace_create, cf_kv_namespace_delete, cf_kv_keys_list, cf_kv_get, cf_kv_put, cf_kv_delete
r2: cf_r2_buckets_list, cf_r2_bucket_create, cf_r2_bucket_delete, cf_r2_objects_list, cf_r2_object_get, cf_r2_object_put, cf_r2_object_delete, cf_r2_objects_delete
d1: cf_d1_databases_list, cf_d1_database_get, cf_d1_database_create, cf_d1_database_delete, cf_d1_query
pagerules: cf_page_rules_list, cf_page_rule_create, cf_page_rule_delete
rulesets: cf_rulesets_list, cf_ruleset_get, cf_ruleset_update, cf_waf_entrypoint_get, cf_cache_ruleset_get
queues: cf_queues_list, cf_queue_create, cf_queue_delete
tunnels: cf_tunnels_list, cf_tunnel_create, cf_tunnel_delete
loadbalancers: cf_pools_list, cf_load_balancers_list, cf_load_balancer_get, cf_load_balancer_create, cf_load_balancer_delete
ssl: cf_ssl_certificate_packs_list
emailrouting: cf_email_routing_rules_list, cf_email_routing_rule_create, cf_email_routing_rule_delete
turnstile: cf_turnstile_widgets_list, cf_turnstile_widget_get, cf_turnstile_widget_create, cf_turnstile_widget_delete
core: cf_api, cf_graphql（逃生口/GraphQL）

## 账号 ID 解析
多数工具需要 account_id：参数显式传入 > config.default_account_id > 自动取 token 可见的第一个账号（缓存）。cf_login_token 验证 token 时顺带记录账号列表。
