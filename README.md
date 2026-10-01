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
- `config/ProxyRules.conf` is the current Shadowrocket source and has been uploaded to KV. Its remote SHA-256 matches the source; a wrong token returns 404.
- OpenClash and v2rayNG keys are intentionally absent and return 404. Their full configurations need platform-specific generators and validation before they are published. Do not add placeholder or credential-bearing files to Git.
- The existing client/router configurations have not been switched to these new URLs.

## Updating Shadowrocket from GitHub

The GitHub Actions workflow publishes `config/ProxyRules.conf` on changes to `main` after configuring a scoped Cloudflare API token. In the repository settings, add the repository variable `CLOUDFLARE_ACCOUNT_ID` and the repository secret `CLOUDFLARE_API_TOKEN`. Scope the token to this account's Workers KV Storage Edit permission. Until those are configured, the publish job is skipped; local deployment through Wrangler remains possible. Keep upstream airport subscription URLs and node credentials in a protected secret store, not in this repository.

Run `npm test` before deployment. For local publication, run `wrangler kv key put current/ProxyRules.conf --binding CONFIG_KV --path config/ProxyRules.conf --remote` from this repository with an authenticated Wrangler session. Do not publish OpenClash or v2rayNG configurations until generation and client-specific validation are complete.
