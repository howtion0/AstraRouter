# AstraRouter Cloud

An independent, lightweight control plane for AstraRouter. Debian 12, the kernel WireGuard module and a single TypeScript/Node.js HTTP service. No external database or application gateway is needed for the device synchronization MVP.

## Device and browser architecture

The RK3576 initiates WireGuard to the public Linux hub on UDP 51876. The hub has VPN address 10.88.0.1, with the first board assigned 10.88.0.2. The device API binds to 10.88.0.1:18080 and receives requests only over a private route. No default route or general IP forwarding is configured by the hub script.

The next browser-facing layer will implement account registration, login, device binding, and a dashboard. A user can open an HTTPS page in a mobile browser and send actions to the cloud; the board obtains these tasks during synchronization. Browser authentication will be independent of device enrollment. The browser must never obtain the board token or the WireGuard private keys. A public HTTPS listener and domain/certificate are pending. The existing device API is separate and not a public browser registration API.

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

This creates an enrollment file at `/root/astrarouter-cloud-enrollment/rk3576.json`. It contains the private device API token and must be securely transmitted to the board, never committed. Existing enrollment and keys are preserved. The server stores only a token hash. The board client must configure the new endpoint and hub public key in its existing managed WireGuard backend, then use the separate API token. The board-side automatic synchronization loop remains to be integrated.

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

The response includes `revision`, `desired`, pending `tasks`, `pollAfterMs` (30000), and `serverTime`. The server accepts acknowledgements with a task ID and outcome `completed` or `failed`. The server records acknowledgements and excludes completed/expired tasks. The device should persist completed task IDs before reporting acknowledgements to avoid repeating actions after a restart. Desired configuration and task payloads must be validated by the board before application. Device IDs, task IDs, status fields, body size, queue length and connection counts are bounded. An operator can edit the root-owned device configuration JSON by atomic replacement while preserving IDs and incrementing the revision for changes to desired configuration; a browser administration API is planned.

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
