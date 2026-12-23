# AstraRouter TokenHub

The board-side TokenHub integrates [Sub2API v0.2.32](https://github.com/Wei-Shaw/sub2api/tree/v0.2.32) as a separately operated native model gateway. The TypeScript Worker is registered with the existing Controller. Sub2API handles upstream credential management, model proxying, issued Keys and its usage ledger; PostgreSQL and Redis are its runtime dependencies. All upstream credentials and database data stay on the board. The existing cloud portal proxies a narrow admin API across the authenticated account binding and WireGuard tunnel.

## Layout

- `sub2api.ts`: typed administrative adapter for the pinned Sub2API HTTP API.
- `worker.ts`: bounded private model API and authenticated management endpoint, controller health/status reports.
- `web/`: TokenHub control plane UI, mounted within the existing AstraRouter Web portal.
- `deploy/`: native backend systemd units, board setup, Windows Pi configuration script.

## Local deployment

1. Obtain the official `sub2api_0.2.32_linux_arm64.tar.gz` from [release v0.2.32](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.32). Verify SHA256 `34ba642c7490214ad1af63e429ce73c814f1a5db7a6b99e7680487fd2b5af381`. The upstream executable and source are linked instead of copied into Git.
2. On Debian 12 ARM64 prepare PostgreSQL 15 and Redis 7. The install script is for a newly installed, dedicated database/Redis instance on the target board. It sets loopback service configuration and the dedicated `astra-tokenhub.slice` resource limits (768 MiB RAM, no additional swap, 1.5 CPU quota). Review existing database instances before using this script on another machine.
3. Run `sudo bash src/tokenhub/deploy/install.sh /path/to/verified/archive`. The script creates the dedicated account, database, systemd unit, and private configuration files under `/etc/astrarouter-tokenhub/`. Check `curl http://127.0.0.1:18085/health` and the slice's memory usage. The upstream server is bound to loopback.
4. Build with `npm run build` and enable `ASTRA_TOKENHUB_THREAD=true` in the controller unit's drop-in on the board. Restart Controller. The worker exposes admin port 18083 to loopback and the cloud WireGuard peer with a separate secret, and API port 18084 for private network clients carrying an issued `sk-astra-…` Key. It forwards allowed model requests and streaming responses without calling the cloud management portal.
5. The cloud Web service needs the matching private `relaySecret` in its `/var/lib/astrarouter-web/tokenhub-relay` file with mode 0600, readable only by its service identity. Deploy the web assets from `web/` alongside the existing app and restart the existing portal. The public `/api/tokenhub` requires the logged-in device owner, and writes require the expected HTTPS Origin. The public site does not expose the native Sub2API admin API.
6. From the authenticated control panel add a user-owned official DeepSeek API Key, configure the internal overall budget, and issue an independent terminal Key. The display shows masked Keys and actual Sub2API accounting; its configured model pricing is an internal estimate rather than an upstream billing statement. Do not put an upstream or distributed Key into source, logs or command history.

## Windows Pi CLI

Connect to the board's AP or an authorized private network path. The board API URL is `http://10.77.0.1:18084/v1` on the AP. A wired development client may use `http://10.42.76.124:18084/v1` if reachable. Model traffic is local HTTP on the private network; remote administrative traffic goes through the authenticated HTTPS/WireGuard path. For networks outside your trust boundary, configure HTTPS before using the model endpoint.

`deploy/windows-pi.ps1` consumes an issued Key through stdin, keeps the original Pi provider credentials and makes the `astra` provider the default. It backs up the preexisting configuration in the Windows user's `.pi/agent` directory. Use Pi's existing `--provider astra --model deepseek-flash --no-tools --no-session --print` flags to run a bounded connectivity test. The key is read from the existing Pi credential store rather than exposed in process arguments. If using the optional `-KeyFile` parameter for Windows OpenSSH, place the one-time file in the Windows user private directory; the script deletes it immediately after reading.

## Validation

`npm test` includes the Key masking test and the other existing AstraRouter tests. The actual RK3576 and Windows end-to-end validation is recorded in [VALIDATION.md](VALIDATION.md). Source code: the upstream Sub2API is maintained independently under its own [license](https://github.com/Wei-Shaw/sub2api/blob/v0.2.32/LICENSE); the AstraRouter adapter is covered by this repository's license.
