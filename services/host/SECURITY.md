# Host 后端的安全机制与约束

本文说明 `services/host`（Host Worker）和平台 App `bizsnap.platform` 的安全机制、它们依赖的前提和已知限制，按 OWASP ASVS 的相关章节组织。接口细节见 [API.md](API.md)，部署见 [DEPLOY.md](DEPLOY.md)。

## 1. 信任边界

| 主体 | 如何认证 | 能做什么 |
|---|---|---|
| 浏览器中的用户（Shell、管理后台） | 会话 Cookie（§2） | `/api/*`，按角色权限（§5） |
| App 前端（Graft 运行域中的 iframe） | 不直接访问 Host；经 Shell 取得 Rootstock 令牌 | 只能调用 Rootstock 网关，范围是用户权限与 App 授权的交集 |
| App 后端（Rootstock 中） | Rootstock 签发的 Host 令牌（`aud: "host"`） | `/host/v1/*`，按 host scope |
| 运营方 | `OPERATOR_KEY`（Bearer） | `/api/operator/*`：建删租户、部署平台 App、健康检查 |
| Rootstock | Host 用每个租户自己的签名密钥签发断言；用 `ROOTSTOCK_OPERATOR_KEY` 登记租户 | — |

## 2. 认证与会话（ASVS V2、V3）

- 密码：PBKDF2-SHA256，100 000 次迭代（Workers 允许的上限），16 字节随机盐，比较用恒定时间。密码至少 10 个字符，最多 1024 个，先做 NFKC 规范化。
- 登录名不存在时也计算一次哈希（固定的假哈希），响应时间不暴露账户是否存在；失败统一返回 `401 E_UNAUTHENTICATED`。
- 锁定：同一租户、同一登录名连续 5 次密码错误后锁定 15 分钟（`429 E_RATE_LIMITED` 和 `Retry-After`）。修改密码时输错当前密码同样计数，已登录的会话不能用来猜密码。超过一天没有再尝试的失败记录会被清理。
- 初始密码：管理员创建用户、重置密码，以及运营接口创建租户的首个管理员，都要求首次登录后修改密码；在此之前除了改密码、查看会话和退出，其他接口返回 `403 E_PASSWORD_CHANGE_REQUIRED`。
- 会话令牌：32 字节随机数，数据库只保存 SHA-256；Cookie `__Host-bizsnap_session`（HttpOnly、Secure、SameSite=Lax、Path=/；本地 http 开发时为 `bizsnap_session`）。空闲 7 天失效，最长 30 天。会话绑定租户：另一个租户的地址不认它。
- 修改密码结束该用户的其他会话；管理员重置密码、停用或删除用户时结束该用户全部会话，并断开其实时连接，同时请 Rootstock 吊销该用户的令牌。修改用户的角色或角色的权限后，用户因此不能再使用的 App，Host 请 Rootstock 按 App 吊销该用户发往或经过这些 App 的令牌（`revokeUser(…, apps)`），其他 App 不受影响，审计记录 `lostApps`。其余的变化（同一 App 内权限变少）在已签发的令牌到期后生效：Rootstock 访问令牌最长有效 120 秒（租户策略可调为 30–600 秒）。卸载 App 时删除它的授权，Rootstock 在 `ROOTSTOCK_AUTH_CACHE_MS`（默认 2 秒）内对所有令牌生效，不需要逐个用户吊销。
- 不支持多因素认证和单点登录。

## 3. CSRF（ASVS V4.2、V13）

除 GET/HEAD/OPTIONS 外，所有 `/api` 请求必须带与 Shell 同源的 `Origin`（另可用 `SHELL_ORIGINS` 列出开发服务器），请求体必须是 `application/json`（上传包为 `application/octet-stream`），否则返回 `403 E_CSRF`。这两种内容类型无法由跨站表单发出。`/host/v1` 和 `/api/operator` 只认 Bearer 令牌，不认 Cookie。

## 4. 租户隔离（ASVS V4.1、V8）

- 租户解析：`subdomain` 模式取 `<tenant>.<BASE_DOMAIN>` 的第一段，必须是单个标签且符合租户 id 规则；`single` 模式固定为 `DEFAULT_TENANT`；`header` 模式取 `X-BizSnap-Tenant` 头，只在请求发往 localhost 或设置了 `ALLOW_HEADER_TENANT=1`（预发布）时工作，否则所有请求返回 `500 E_CONFIG`。
- 保留名：`www`、`ops`、`api`、`admin`、`app`、`static`、`mail`、`status`、`docs` 等（完整列表见 `src/validate.ts` 的 `RESERVED_TENANT_IDS`）不能作为租户 id；即使数据库中已有同名租户，子域名也不会解析到它。
- 数据：D1 中除租户表外，每张表的主键都以 `tenant_id` 开头，每条查询都带 `tenant_id` 条件；会话按令牌哈希查找后再核对租户。R2 中的对象都在 `t/<tenant>/` 前缀下。删除租户时删除 Rootstock 租户（及全部 App 数据）、D1 中该租户的所有行和 R2 中该前缀下的对象。
- `/host/v1`：令牌由 Rootstock 签发并校验（JWKS 来自 `ROOTSTOCK_URL`），租户取自令牌的 `tnt`；在 `subdomain` 模式下还必须与请求的子域名一致。
- 签名密钥：每个租户一把 Ed25519 私钥，用 `KEY_ENCRYPTION_KEY` 经 HKDF（以租户 id 为 info）派生的 AES-256-GCM 密钥封存在 D1 中，租户 id 同时作为附加数据，封存值不能挪给另一个租户。
- App 数据在 Rootstock 中按租户、按 App 隔离，Host 不直接访问。

## 5. 授权（ASVS V4）

- 用户的功能权限是其角色权限的并集；管理接口需要 `app:bizsnap.platform:admin`（内置角色 `admin` 拥有 `*`）。最后一个活动管理员不能被停用、降级或删除。
- 签发 Rootstock 令牌时，scope 是用户功能权限与目标 App 的交集（同包规则、用户委托权限、管理员预先信任），算法见 API.md §5.1。没有任何交集时不签发。
- App 的应用程序权限在安装时由管理员确认：平台敏感 scope、`host:*` 和其他包未导出的 scope 必须逐项批准。
- 部署时 Installer 让 Rootstock 核对授权（`requireGrant`）：授权缺少包申请的任何一项（应用程序权限、委托权限、离线、出站地址、公开路径）都不会切换到新代码。管理员没有批准全部 `needsApproval` 项时不核对，缺的那些在运行时被拒绝。单后端的包把授权随部署一起写入（新代码不会在没有授权时运行，切换失败时授权也会复原）；多后端的包先逐个写入授权、上传并核对，再在一个部署组里同时切换，要么全部切换，要么都不切换。
- 不使用 Rootstock 的命名 ceiling：令牌的 scope 本来就按目标 App 收窄到很小（API.md §5.1），命名 ceiling 也表达不了委托。角色变更最长一个令牌周期（默认 120 秒）后生效。
- 不开启 Rootstock 的 `requireConsentForDelegation`：Host 签发的 ceiling 已经只含用户同意或管理员预先信任的委托权限，是唯一的权威来源；开启后还要把每次在线同意同步到 Rootstock，两处记录可能不一致，却没有增加保护。
- 平台 App 的每个路由都检查 scope；只供 Host 调用的路由（读取业务审计、默认布局）要求 `host` 身份。推送（`/host/v1/push`）只接受平台 App 以自身身份调用，事件类型限定为 `notification` 和 `prefs.changed`。

## 6. 运营接口

`OPERATOR_KEY` 以恒定时间比较。运营接口不按租户区分，任何子域名都能调用，所以：

- `OPERATOR_KEY` 至少 32 字节随机数，只放在 secret 中，不写进仓库和日志。
- 创建租户时，如果 Rootstock 里已有同名租户（同一网关上的另一个 Host，例如预发布），默认拒绝（`409`）：否则新 Host 会改写它的 issuer、公钥和 `hostUrl`，接管其中的 App 和数据。确实要接管时显式传 `adopt: true`，审计记下原来的 issuer。预发布和正式环境最好使用不同的 Rootstock 网关，或者至少使用不同的租户名。
- 建议在 Cloudflare 上用 WAF 规则或 Access 把 `/api/operator/*` 限制在运营方的来源地址。

## 7. 包上传（ASVS V12）

- 请求体最大 50 MB（先看 `Content-Length`，读完后再核对）。
- 解包上限：最多 5000 个条目，解压后合计最多 64 MiB；按 ZIP 中央目录的大小计数，解压不会超过声明的大小。超过时返回 `422 E_PACKAGE_INVALID`。
- 条目名必须是普通相对路径：不允许以 `/` 开头、`.` 或 `..` 段、空段、反斜杠和控制字符。
- 包内的前端（`.graft`）和后端（`.rootstock`）只解压各自的清单（最大 1 MiB）用于检查；前端再按 Graft 的规则完整检查，上限与整个包相同。后端由 Rootstock 在部署时检查。
- 清单按 `@bizsnap/manifest` 校验；同一版本号重新上传不同内容时拒绝（`409`）。
- 存入 R2 的只有：原包、每个前端的 `.graft`、`assets/` 下的文件和清单声明的小部件配置 schema、图标。

## 8. 静态文件与 SVG（ASVS V5.3、V14）

- `/api/catalog/packages/{id}/{version}/files/*` 只提供 `assets/`、声明的 schema 和图标，需要登录；类型按扩展名固定（svg、png、webp、json，其余为 `application/octet-stream`），带 `X-Content-Type-Options: nosniff` 和 `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`，SVG 中的脚本不会执行。
- `.graft` 下载只给能使用该 App 的用户，文件名含内容哈希。
- Shell 页面带 CSP（`script-src 'self'`、`frame-src` 只允许 Graft 运行域、`frame-ancestors 'none'`）、HSTS、`X-Frame-Options: DENY`、COOP/CORP、Referrer-Policy、Permissions-Policy。

## 9. 实时事件（SSE）

每个会话一条连接（新连接替换旧的），每个用户最多 8 条（超过时关闭最早的），每条最长 10 分钟后由服务端关闭、客户端带 `Last-Event-ID` 重连。事件保留 5 分钟、每租户最多 2000 条，只投递给目标用户或会话。

## 10. 速率限制

Host 自身只对登录和修改密码限流（§2）。其余接口依赖：

- Rootstock 对每个 App 的速率限制和配额；
- 建议在 Cloudflare 上配置速率限制规则，至少覆盖 `POST /api/auth/login`（按来源 IP）、`/api/operator/*` 和 `POST /api/admin/packages`。

## 11. 日志与审计（ASVS V7）

- 日志（`wrangler tail`）只记录未处理异常及其 requestId、后台任务失败；不记录请求体、密码、会话令牌、访问令牌或 secret 的值。错误响应只带 `code`、`message` 和 `requestId`。
- Host 审计记录登录、用户与角色变更、权限授予与撤销、包的安装/升级/卸载、secret 的设置（只记名字）、运营操作，附带操作者和来源 IP。业务审计在平台 App 中。
- App 的 secret 只写：经 Host 直接写入 Rootstock，不保存在 BizSnap，也不会再返回。

## 12. 密钥管理

| secret | 用途 | 丢失或泄露的后果 |
|---|---|---|
| `KEY_ENCRYPTION_KEY` | 封存各租户的签名私钥 | 丢失：所有租户无法再签发令牌（必须离线备份）；泄露且 D1 也泄露：可冒充任意用户。目前不支持轮换 |
| `OPERATOR_KEY` | 运营接口 | 泄露：可建删租户。可随时更换（`--update-secrets`） |
| `ROOTSTOCK_OPERATOR_KEY` | 在 Rootstock 登记租户 | 泄露：可改动 Rootstock 的租户登记。随 Rootstock 一起更换 |

## 13. 已知限制

- `header` 模式让调用方自选租户，只能用于预发布（§4）。
- 同一 Cloudflare 账户中，Host 在 workers.dev 地址上时 Rootstock 无法回调 `/host/v1`（DEPLOY.md）。
- 无多因素认证；锁定按登录名而不是来源 IP，所以针对一个账户的猜测会让该账户暂时无法登录。
- 吊销后已签发的访问令牌最长仍有效一个令牌周期（默认 120 秒）。
