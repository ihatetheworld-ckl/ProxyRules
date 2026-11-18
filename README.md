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
- Shadowrocket 对常州大学 `sso.cczu.edu.cn`、`studentwork.cczu.edu.cn` 设置精确 `skip-proxy` 例外，修复企业微信“智慧学工”登录 HTTP 400。
- 通用 v2rayNG 配置以美国 VLESS 为默认境外出口，为兼容不同版本，未包含 Hysteria2。

## Safari Google 搜索入口修复

线上 Shadowrocket 配置将 `www.google.cn` 精确优先走代理，并把该主机自动跳转到 `www.google.com`。路径、搜索词和查询参数原样保留；HTTPS 处理主机只有 `www.google.cn`，不包括 `www.google.com` 结果页、其他 Google 域名或学校站点。仅将入口改成代理仍会显示 Google 中国的手动中转页，需配合这条 URL 重写。

HTTPS 跳转需要每台设备自己的、已安装并受系统信任的 Shadowrocket 证书。线上配置仅包含主机名和规则，不包含 CA 证书、PKCS#12、私钥或证书密码；下载配置不会自动建立系统证书信任。

- 当前 iPhone 已生成并信任本机证书，使用 `ProxyRules_Google.conf` 实测成功；这是独立的本地修复副本，线上发布不会自动替换它。
- 更新或切换远程配置前，建议按 [Shadowrocket 手册的证书模块步骤](https://github.com/LOWERTOP/Shadowrocket#证书模块)，把已信任的证书内容和对应密码保存在仅本机使用的证书模块中。启用该本地模块后，远程配置更新不会覆盖它；模块不应扩大 `hostname` 范围。
- 新设备需要在本机生成、安装并信任其自己的证书，再启用 HTTPS 处理。若尚未设置证书，请完成设备侧设置后再使用此跳转功能；单有线上规则不代表 HTTPS 跳转已生效。
- 不要把手机导出的完整配置提交回仓库或上传到线上 KV，因为导出文件可能包含本机证书私钥。每台设备的证书模块同样不纳入线上分发。

OpenClash、v2rayNG 仅接收共同规则源新增的精确入口代理规则，不接收 Shadowrocket 的 URL 重写或 HTTPS 解密设置。这两端的规则同步不等于在 iPhone Safari 中启用了自动跳转。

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

账号 ID 未设置时，发布任务跳过；账号 ID 已设置但 API Token 缺失时，凭据检查失败。2026-11-18 已通过本次 `main` 提交触发的 [GitHub Actions 发布任务](https://github.com/ihatetheworld-ckl/ProxyRules/actions/runs/44222536755)，完成 11 项测试、读取节点基线、生成和 KV 发布。三条原下载链接均实际返回 HTTP 200，发布后下载校验通过。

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

### 2026-11-18：Safari Google 搜索中转页修复

iPhone 实查确认 Safari 搜索进入 `https://www.google.cn`，请求被前面的 `.cn,DIRECT` 规则命中。将其单独改为代理后，新搜索仍出现手动中转页；加入精确主机 URL 重写并配置本机受信任证书后，Safari 地址栏英文搜索与带中文参数的搜索都能自动进入 Google 结果页。

此次将已验证的规则同步到线上源：在通用直连表之前新增 `DOMAIN,www.google.cn,国外流量`，追加保留路径及参数的 302 跳转，并将 `[MITM]` 主机限定为 `www.google.cn`。此前智慧学工的两个 `skip-proxy` 例外保留。节点、DNS、私有下载地址和其他分流策略不变。证书及私钥仅留在设备上；证书保存与远程更新要求见上节。

11 项自动测试通过，修复提交 `29ddb36` 已由上述 Actions 任务发布。三条原链接均返回 HTTP 200；Shadowrocket 成品与源文件逐字一致，包含 Google 跳转和学校例外，且不含证书私钥字段。OpenClash、v2rayNG 成品仅新增精确入口规则；移除该新增条目后，规范化 SHA-256 与发布前一致，确认未改动节点、DNS 或其他配置。

### 2026-11-11：企业微信“智慧学工”HTTP 400 修复

在 Shadowrocket 的 `skip-proxy` 中追加 `sso.cczu.edu.cn`、`studentwork.cczu.edu.cn`，使这两个精确域名跳过本地 HTTP 代理，仍通过 TUN 和既有 `.cn` 直连规则处理。不扩大到整个学校域名，不更改全局路由、DNS 或节点设置。

iPhone 镜像实查确认：报错为学校 Tomcat 返回“请求目标中找到无效字符”，相关 HTTP 登录请求已命中 `DOMAIN-SUFFIX,cn,DIRECT`，登录地址含嵌套跳转及 `#` 片段。加入例外后，在 Shadowrocket 保持开启时连续两次从企业微信工作台进入智慧学工“应用中心”成功；此对照支持本地 HTTP 代理兼容性判断，未进一步抓取并逐字比较线上的原始 HTTP 请求。单独的 `DIRECT` 分流不能替代本次例外。

生成器直接保留完整 Shadowrocket 配置中的通用设置；OpenClash 和 v2rayNG 不使用该字段，本次无须修改其生成逻辑。固定线上下载地址保持不变，客户端需更新配置后重新连接。手机上的 `ProxyRules_CCZU.conf` 是现场验证的本地修复副本，不会因线上发布自动变更。

9 项自动测试通过，修复提交 `6658e8d` 已由上述 Actions 任务发布到 Cloudflare KV。发布后从三条原链接下载验证：Shadowrocket 与提交的源配置逐字一致，包含两个精确例外；OpenClash 和 v2rayNG 的 SHA-256 与发布前一致。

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
