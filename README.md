# ProxyRules private distribution prototype

This private repository contains a read-only Cloudflare Worker gateway backed by a Workers KV namespace. KV has no direct public download URL; the Worker serves only three fixed keys after validating a separate 64-character lowercase hex token for each client.

| Client | KV key | Worker secret |
|---|---|---|
| Shadowrocket | `current/ProxyRules.conf` | `TOKEN_SHADOWROCKET` |
| OpenClash | `current/openclash.yaml` | `TOKEN_OPENCLASH` |
| v2rayNG | `current/v2rayng.json` | `TOKEN_V2RAYNG` |

The URL format is `https://<worker>.workers.dev/<client>/<token>/<filename>`. Tokens are bearer credentials: anyone who obtains one can fetch that client's configuration. Keep them out of Git, screenshots, and logs; rotate a single client token if its link leaks. The gateway intentionally returns 404 for invalid tokens and does not cache private responses. The three tokens are stored as Worker secrets and in the owner's macOS Keychain, not in this repository.

## Current deployment status

- The Worker is deployed at `https://proxy-rules-gateway.proxy-split-eval-6862a50c.workers.dev`.
- `config/ProxyRules.conf` is the canonical routing-policy source for three generated client files. The generator reads its explicit domain rules and a private OpenClash node baseline from the KV key `source/openclash-base.yaml`; this baseline is not reachable through the Worker.
- All three generated files are in KV. Each authorized remote download has the same SHA-256 as its local output; cross-client tokens and attempts to access the private baseline return 404.
- OpenClash output passed the router's installed Mihomo configuration test. The v2rayNG full Xray JSON passed Xray-core `run -test` with v26.3.27. Android import/runtime behavior still requires testing in the actual app.
- The generic v2rayNG JSON uses US VLESS by default for all foreign traffic, including Bybit. Hysteria2 is not included in this cross-version profile; adding it requires app/core-version-specific validation.
- The user has imported the Shadowrocket URL. OpenClash now uses the `ProxyRulesRemote` remote subscription, with its 04:00 daily update cron enabled and running. Android import is not yet verified on a physical device.

## 2026-10-05 policy change (published)

The canonical Shadowrocket source no longer has a Bybit-only proxy group or US automatic selection. Known Bybit domains target the common foreign policy. US VLESS is the manual group's default, while Hysteria2 remains selectable. The generator removes the old OpenClash Bybit and url-test groups and removes the Taiwan outbound from the generic v2rayNG JSON. Eight unit tests and Xray static validation passed using the private KV node baseline. All three KV outputs were published and their private downloads verified. SSH to the router closed before key exchange, so the running router has not been forcibly refreshed or traffic-tested this time; refresh its subscription or allow the existing daily job to fetch the new version.

## Updating all clients from GitHub

### 2026-10-14 Feishu static-script routing fix

Explicit direct rules for `feishu.cn` and `feishucdn.com` precede advertising and remote routing lists. They cover the reported primary and backup China script CDN hosts. Shadowrocket Host DNS uses AliDNS DoH; OpenClash gets matching domestic nameserver policies, and v2rayNG gets domestic DNS and direct routing from the same source. CDN IP addresses remain dynamic. International Lark routing is unchanged. Nine automated tests passed; the three private download outputs were published and matched the generated files.

The actual cause of the reported CONNECT 503 remains unconfirmed. Before the user refreshed the configuration, both reported CDN roots timed out through local HTTP proxy port 1082. After confirmed reconnection, both returned HTTP 404 in 0.14/0.44 seconds, confirming restored HTTPS transport; root-path 404 does not test any particular script. A real login-page script on `sf3-scmcdn-cn.feishucdn.com` downloaded with HTTP 200 (1,278,289 bytes, 0.14 seconds). The anonymous entry redirects to login, and Chrome JavaScript reading through AppleScript is disabled. Authenticated table scripts and rendering still require browser confirmation.

The GitHub Actions workflow fetches the private node baseline from KV, generates all three formats, and publishes the outputs when `config/ProxyRules.conf` or generator code changes on `main`. In repository settings, add variable `CLOUDFLARE_ACCOUNT_ID` and secret `CLOUDFLARE_API_TOKEN`. Scope the token to this account's Workers KV Storage Edit permission. Until those are configured, the publish job is skipped, so editing GitHub alone does **not yet** change the live clients. Local publication through Wrangler remains possible. Keep upstream airport subscription URLs and node credentials in a protected secret store, not in this repository.

Run `npm ci && npm test` before deployment. For local generation, first retrieve the private baseline to a local file, then run `node scripts/build.mjs <private-baseline.yaml> dist`. Do not commit `dist`, baseline files, subscription URLs, node credentials, or download tokens to Git. If nodes change, refresh the baseline KV key separately; a policy-only GitHub update does not refresh provider credentials.

OpenClash rollback files on the router: `/etc/config/openclash.bak-20261001-remote`, `/etc/openclash/config/openclash_all.yaml.bak-20261001-remote`, and `/etc/openclash/openclash_all.yaml.bak-20261001-remote`. The old source remains `/etc/openclash/config/openclash_all.yaml` and was not deleted.
