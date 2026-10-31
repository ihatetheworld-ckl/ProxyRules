# ProxyRules 代理分流配置与私有分发

维护一份共同分流规则，生成 Shadowrocket、OpenClash 和 v2rayNG 三端配置，通过 Cloudflare Worker + Workers KV 提供固定地址下载。

## 配置下载

以下链接已包含下载令牌，可直接复制到对应客户端，无需替换占位符。

| 客户端 | 完整下载链接 | 格式 |
|---|---|---|
| Shadowrocket（小火箭） | [下载 ProxyRules.conf](https://proxy-rules-gateway.proxy-split-eval-6862a50c.workers.dev/shadowrocket/e616306503aabf0600ad91862953d18ad754dab85c146245c93c09022f7ff985/ProxyRules.conf) | Shadowrocket 配置 |
| OpenClash | [下载 openclash.yaml](https://proxy-rules-gateway.proxy-split-eval-6862a50c.workers.dev/openclash/85501a6882204fd166b289fbbe895241e199143ebf049584d294215c377573fa/openclash.yaml) | Clash/Mihomo YAML |
| v2rayNG | [下载 v2rayng.json](https://proxy-rules-gateway.proxy-split-eval-6862a50c.workers.dev/v2rayng/e5fa7790b0e30aaf2d2532bc666dbd7e9fad9af62dd98d266549506f7e2dc01c/v2rayng.json) | 完整自定义 Xray JSON |

使用时复制链接地址，而不是本 README 页面的地址。Shadowrocket 导入的是配置文件，不是机场节点订阅；节点需要另行导入，并保持配置引用的名称一致。OpenClash 使用配置订阅入口。v2rayNG 的完整自定义 JSON 导入及订阅更新能力需以实际客户端版本验证，尚未完成 Android 实机验证。

云端文件更新后，下载地址保持不变；客户端仍需手动更新，或通过其已配置的定时任务拉取，必要时重新连接。

按所有者要求，本私有仓库在 README 中保存完整下载链接。下载令牌同时保存在 Worker Secrets 和所有者的 macOS 钥匙串中；它们与发布配置所用的 Cloudflare API Token 不同。节点凭据、机场订阅链接和 Cloudflare API Token 仍不提交到 Git。

## 当前配置策略

- 大陆及局域网流量直连，普通境外流量走代理，保留轻量去广告。
- 美国节点手动选择，默认 `vless-ihatetheworld`，可手动改为 `hysteria2`；不自动测速或故障切换。
- Bybit 已知相关域名并入普通境外流量，不再单设台湾出口。
- 国内外 DNS 分流；飞书 `feishu.cn`、`feishucdn.com` 优先直连并使用阿里 DoH，覆盖主、备用脚本 CDN。
- 通用 v2rayNG 配置以美国 VLESS 为默认境外出口，为兼容不同版本，未包含 Hysteria2。

## 分发原理

1. `config/ProxyRules.conf` 是共同规则源。
2. `scripts/build.mjs` 读取显式域名规则，结合私有 KV 节点基线 `source/openclash-base.yaml`，生成三端文件。
3. 发布工具把生成文件写入 KV 的固定键。
4. 客户端访问下载链接，Worker 验证客户端类型、文件名及令牌，再返回对应配置。

| 客户端 | KV 文件键 | Worker 密钥名称 |
|---|---|---|
| Shadowrocket | `current/ProxyRules.conf` | `TOKEN_SHADOWROCKET` |
| OpenClash | `current/openclash.yaml` | `TOKEN_OPENCLASH` |
| v2rayNG | `current/v2rayng.json` | `TOKEN_V2RAYNG` |

Worker 只开放三个固定文件的读取，支持 GET、HEAD。令牌错误、客户端与文件名不匹配或文件不存在时返回 404；KV 绑定不可用时返回 503。响应设置 `Cache-Control: no-store`。网关不提供文件列表、写入接口或节点基线下载接口，只分发配置，不转发日常网站流量。

## GitHub 自动生成与发布

工作流文件为 `.github/workflows/publish-shadowrocket.yml`。当 `main` 分支中的规则源、生成脚本或工作流等指定文件变更时，执行安装依赖、测试、读取私有节点基线、生成三端文件、发布到 KV。也可在 Actions 页面手动运行。仅修改 README 不会触发配置发布。

需要在仓库设置中配置：

| 类型 | 名称 | 用途 |
|---|---|---|
| Actions 变量 | `CLOUDFLARE_ACCOUNT_ID` | 指定 Cloudflare 账号 |
| Actions Secret | `CLOUDFLARE_API_TOKEN` | 授予目标账号 Workers KV Storage Edit 权限 |

账号 ID 未设置时，发布任务跳过；账号 ID 已设置但 API Token 缺失时，凭据检查失败。修改 GitHub 是否会同步在线配置，取决于这些设置是否完成；本次未重新核验账号侧设置。此前已通过本机 Wrangler 发布并验证下载。

## 本地维护

发布前运行：

```sh
npm ci --ignore-scripts
npm test
```

从私有 KV 读取节点基线到临时文件后，生成配置：

```sh
node scripts/build.mjs <私有节点基线.yaml> dist
```

将 `dist/` 中的成品发布到上表的三个 KV 文件键，再通过下载链接校验内容一致。

不要提交 `dist/`、节点基线、节点凭据、机场订阅链接或 Cloudflare API Token；下载链接仅按所有者要求记录在本 README。机场节点或凭据变更时，应另行更新 KV 节点基线，只改分流规则不会自动刷新机场订阅。

## 验证记录与边界

- 三端在线文件此前已做下载一致性校验；交叉令牌和尝试读取节点基线均返回 404。
- 历史 OpenClash 输出通过旁路由现装 Mihomo 配置检查；v2rayNG JSON 通过 Xray-core v26.3.27 的 `run -test`。这些记录不代替后续版本的设备运行验证。
- 旁路由此前已导入 `ProxyRulesRemote` 订阅，并验证每日 04:00 更新任务。在线发布不等于运行配置已刷新，当前旁路由状态应以实查为准。
- Android 实机导入、流量及后台订阅更新尚未验证。

## 更新记录

### 2026-10-31：README 汉化与完整下载链接

按所有者要求将 README 汉化，写入三端带令牌的完整下载链接。三条链接均已核对本机钥匙串令牌并实际下载验证，返回 HTTP 200。本次仅修改文档，不变更代理规则、节点、Worker 或在线配置内容。

### 2026-10-14：飞书多维表格白屏修复

新增 `feishu.cn`、`feishucdn.com` 的高优先级直连和阿里 DoH 策略，保留动态 CDN 解析，国际版 Lark 路由未改动。9 项自动测试通过，三端配置已发布并校验下载一致。

重连前，主、备用 CDN 经本地 HTTP 代理端口 1082 请求超时；重连后，两个根路径约 0.14 秒、0.44 秒返回 HTTP 404，证明 HTTPS 连接恢复。实际登录脚本返回 HTTP 200，下载 1,278,289 字节。用户随后确认“表格已正常显示”。原 CONNECT 503 对应的具体旧规则或解析环节未能单独确定。

### 2026-10-05：取消 Bybit 独立分流与美国自动选择

Bybit 并入普通境外流量；美国线路改为手动选择，默认 VLESS。OpenClash 生成器移除旧 Bybit 组和自动测速组，通用 v2rayNG JSON 移除台湾出口。8 项自动测试及 Xray 静态检查通过，三端 KV 文件已发布并验证下载。该次 SSH 在密钥交换前断开，未强制刷新或重新测试旁路由实际流量。

## 旁路由历史回滚文件

容器内的历史备份路径：

- `/etc/config/openclash.bak-20261001-remote`
- `/etc/openclash/config/openclash_all.yaml.bak-20261001-remote`
- `/etc/openclash/openclash_all.yaml.bak-20261001-remote`

旧配置源文件为 `/etc/openclash/config/openclash_all.yaml`。以上为历史记录，使用前应检查文件是否仍然存在。
