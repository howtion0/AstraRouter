# AstraRouter Cloud

An independent, lightweight control plane for AstraRouter. Debian 12, the kernel WireGuard module and a single TypeScript/Node.js HTTP service. No external database or application gateway is needed for the device synchronization MVP.

## Device and browser architecture

The RK3576 initiates WireGuard to the public Linux hub on UDP 51876. The hub has VPN address 10.88.0.1, with the first board assigned 10.88.0.2. The device API binds to 10.88.0.1:18080 and receives requests only over a private route. No default route or general IP forwarding is configured by the hub script.

The independent browser portal implements account registration, login, device binding and a dashboard with device status. Browser authentication is separate from device enrollment. The browser cannot obtain the board token or the WireGuard private keys. Users can open an HTTPS page in a standard mobile browser. The owner can submit a board status check or start/stop the existing CSI diagnostics Worker; commands are queued, delivered through the WireGuard device API and acknowledged after controller execution. The browser also displays a separate live CSI frame stream from the active, bounded hardware experiment.

## Build and install

On the development machine, from the project root:

```sh
npm ci
./node_modules/.bin/tsc -p cloud/tsconfig.json
```

On a fresh Debian 12 cloud server, install the runtime packages and transfer `cloud/` including `dist/server.js`, then run:

```sh
sudo apt-get install --no-install-recommends nodejs wireguard-tools
sudo bash cloud/deploy/install.sh
```

The hub key is generated on the cloud server and remains in the mode-0600 WireGuard config. The API uses an independent service user and a 128 MiB memory limit. Data is in `/var/lib/astrarouter-cloud`, and installed software is in `/opt/astrarouter-cloud`. All configured services enable automatic boot startup. Allow UDP 51876 in the cloud security group or server firewall as applicable. Port 18080 should remain private.

To enroll the board, obtain only its public key from the board and run on the cloud:

```sh
sudo /opt/astrarouter-cloud/enroll-board.py BOARD_PUBLIC_KEY YOUR_HUB_HOST:51876
```

This creates an enrollment file at `/root/astrarouter-cloud-enrollment/rk3576.json`. It contains the private device API token and must be securely transmitted to the board, never committed. Existing enrollment and keys are preserved. The server stores only a token hash. The board client must configure the new endpoint and hub public key in its existing managed WireGuard backend, then use the separate API token. The board-side synchronization loop is in `src/tailscaled/cloud-sync.ts` and runs within the existing tunnel Worker. Copy the private enrollment record to `/var/lib/astra-router/tunnel/cloud.json` with mode 0600 and set the existing managed backend endpoint and hub public key. It polls automatically when the tunnel is running, persists the desired revision and command acknowledgements, and uses the controller API for idempotent operations.

## Protocol v1

`POST /v1/sync` with JSON and `Authorization: Bearer <device-token>`, from the enrolled VPN IP.

```json
{
  "deviceId": "rk3576",
  "bootId": "boot-unique-id",
  "status": {"version":"0.1.0", "uptimeSeconds":100, "memoryAvailableBytes":2000000000},
  "acknowledgements": []
}
```

The response includes `revision`, `desired`, pending `tasks`, `pollAfterMs` (10000), and `serverTime`. The server accepts acknowledgements with a task ID and outcome `completed` or `failed`. The server records acknowledgements and excludes completed/expired tasks. The device should persist completed task IDs before reporting acknowledgements to avoid repeating actions after a restart. Desired configuration and task payloads must be validated by the board before application. Device IDs, task IDs, status fields, body size, queue length and connection counts are bounded. An operator can edit the root-owned device configuration JSON by atomic replacement while preserving IDs and incrementing the revision for changes to desired configuration; a browser administration API is planned.

## Verification

```sh
sudo python3 cloud/tests/hub-smoke.py
sudo systemctl status wg-quick@astra-hub astrarouter-cloud
sudo wg show astra-hub latest-handshakes
curl -fsS http://10.88.0.1:18080/health
```

The smoke test uses a transient Linux network namespace and an ephemeral peer, performs a real WireGuard handshake, then verifies authentication failure, configuration pull, task acknowledgement and repeat synchronization. It cleans up the test peer and state. This proves the local cloud hub/device protocol. Public UDP reachability and physical RK3576 enrollment are separate tests.

On the deployed Debian 12 server the smoke test passed on 2026-12-23. The separate API was observed using about 23 MiB of systemd memory. The existing website service was observed active after deployment.

## Stop and inspect

```sh
sudo journalctl -u astrarouter-cloud.service -n 50
sudo systemctl stop astrarouter-cloud.service
sudo systemctl stop wg-quick@astra-hub.service
```

Stopping the hub takes its private device network offline. Credentials, configuration and device data remain on disk.

## Browser portal

Build the web TypeScript along with the cloud service using the command above. On the cloud server run `sudo bash cloud/deploy/install-web.sh`. It starts `astrarouter-web.service` on loopback 127.0.0.1:18081, storing account data in `/var/lib/astrarouter-web`. Set `ASTRA_WEB_ORIGIN` in a systemd override for a different public HTTPS origin.

Configure an HTTPS reverse proxy with a dedicated path. For Caddy, insert the following routes in the intended TLS virtual host while preserving existing routes. Validate the complete configuration and reload it. Do not expose the device API on 18080 to the browser.

```caddyfile
@astraRoot path /astra
redir @astraRoot /astra/ 308
handle_path /astra/* {
    reverse_proxy 127.0.0.1:18081
}
```

Accounts use salted scrypt password hashes, expiring server-side sessions, Secure/HttpOnly/SameSite cookies and origin checks. Sessions are memory-resident and expire on service restart. Registration is capped at 128 accounts and login/registration attempts are rate-limited. Once the RK3576 is enrolled, create a private claim code:

```sh
sudo /opt/astrarouter-web/create-claim.py
```

Provide the binding code from the mode-0600 file printed by the script to the device owner via a private channel; the cloud web service only receives its hash on disk. Existing claims are preserved. The associated device status is displayed only to the owner. Run `python3 cloud/tests/web-smoke.py` on the deployed server to test registration, login, binding, authentication and logout in an isolated state directory.

Verified 2026-12-23: the production public HTTPS portal and CSS returned HTTP 200, an unauthenticated session request returned HTTP 401, and an isolated test of the deployed web release passed registration, password hashing, session authentication, invalid claim and cross-origin rejection, binding with synthetic device status, logout and login. The physical RK3576 was subsequently enrolled and verified through the public UDP WireGuard endpoint. After a full board reboot a new boot ID appeared in cloud telemetry without manual tunnel startup. The device retains its existing default route and Node process architecture. A separately registered test account sent a status query and disabled/re-enabled the actual CSI diagnostics Worker through the cloud, with completed acknowledgements and final running state. A user account also bound the physical board and issued completed control commands.

## Live CSI

The tunnel Worker uses a 500 ms timer to upload newly captured, de-identified amplitude matrices through `POST /v1/csi`. The device API authenticates the VPN IP and token, accepts bounded batches of up to 40 frames, and maintains the most recent 64 frames in the cloud service's tmpfs runtime directory. The browser portal authorizes its owner session and streams fresh batches through Server-Sent Events (`GET /api/csi-stream`), closing slow clients after bounded backpressure. The ordinary device status and control synchronization stays at about ten seconds.

The page renders per-antenna amplitude curves, a time-frequency heatmap, adjacent-frame normalized change score, and an activity indicator that automatically calibrates on the first live stream, using at least 12 seconds and 30 valid scores. A detected activity episode is temporarily held for two seconds; the user can manually recalibrate. The indicator uses “suspected human activity” or “no activity detected”, and resets on source changes or stale streams. The score describes channel change; it is not a validated static-person or room-occupancy classifier. When the hardware experiment stops, the browser changes to a historical snapshot or waiting state. The CSI diagnostics Worker switches are distinct from the experimental capture service.

Use only the existing authorized, bounded hardware capture procedure in [CSI live lab](../src/csi-worker/live/README.md), with its stock driver rollback. The cloud page does not start a driver experiment automatically. The time-sensitive driver trial still has its original 20-minute limit; the normal WireGuard device service continues independently.

[Physical board and CSI streaming verification](../docs/evidence/integration/cloud-rk3576-20261223.md).

## Web control center and AI

The account-bound Web console provides device/uplink/AP/peer information, WireGuard counters, CSI, model and decision status, cloud task results, controller resource metrics, worker controls, scheduler controls and recent redacted runtime logs. Access is available from an ordinary mobile or desktop browser. The device API now carries bounded, curated diagnostic detail in its normal sync response. Raw credentials and arbitrary shell execution are excluded.

The cloud device service also listens on the WireGuard-only address `10.88.0.1:18443` for a fixed-destination opaque TCP relay to `api.deepseek.com:443`. The board verifies the original DeepSeek TLS certificate with SNI. The relay accepts only the enrolled board IP. Use the private board service override `ASTRA_DEEPSEEK_TLS_FORWARD_HOST=10.88.0.1` and port 18443; never publish that port to the Internet.

The portal can queue a user question for the Pi SDK or send a clearly marked simulated critical event to the actual controller message bus. Cloud requests remain subject to the existing durable rate/budget rules. AI output and command acknowledgements are displayed separately.

On 2026-12-23 an isolated authorized account sent the simulated critical event through the real Web control handler. The board's local **rule-fallback** classified it as wake, persisted and announced the wake task, and the real Pi SDK called DeepSeek Flash over WireGuard. The result recorded status pass, HTTP 200 and 2720 ms. This verifies the wake path but does not establish successful NPU reasoning for this event.
