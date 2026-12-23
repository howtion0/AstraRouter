# TokenHub real-hardware validation — 2026-12-24

## Runtime and provenance

- EmbedFire LubanCat-3 (RK3576, aarch64), Debian 12, kernel 6.1.99-rk3576, 3895 MiB visible RAM.
- Upstream [Sub2API v0.2.32](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.32) Linux ARM64 release, verified published archive SHA256 `34ba642c7490214ad1af63e429ce73c814f1a5db7a6b99e7680487fd2b5af381`. PostgreSQL 15.20 and Redis 7.0.15 from Debian package indexes; 13 package archives downloaded on Mac and checked against signed-index SHA256 before transfer. The upstream project source remains linked.
- Native Sub2API, PostgreSQL and Redis services running in `astra-tokenhub.slice` (768 MiB hard limit, 512 MiB high, 1.5 CPU quota, swap max 0). At 00:13 CST this slice used 132911104 bytes (~127 MiB); Sub2API service used 50614272 bytes (~48 MiB). Controller including TokenHub Worker used 104976384 bytes (~100 MiB) under 320 MiB max and 2 CPU quota. Available host RAM was 2335 MiB.
- Sub2API official administrator acknowledgment v2026.06.10 was submitted after the device owner explicitly authorized it. The gateway stores the owner's existing official DeepSeek credential; raw credentials are absent from this repository and the public telemetry.

## Actual Windows Pi CLI request

At 00:12 CST Windows Pi CLI 1.5.2 was configured with the AstraRouter provider and a distinct, limited Key named `Windows Pi CLI`. The previous DeepSeek provider credentials and settings were backed up locally on Windows. The new provider became the default. A real `--provider astra --model deepseek-flash --no-tools --no-session --print` test returned `ASTRA_TOKENHUB_OK` and exit 0. The request was streamed, and the board gateway recorded the following:

| Field | Observed |
| --- | ---: |
| Key ID | 1 |
| Model | deepseek-flash |
| Input tokens | 441 |
| Output tokens | 13 |
| Total tokens | 454 |
| Sub2API actual cost | $0.00007395 |
| Gateway duration | 953 ms |
| Internal starting / remaining balance | $5 / $4.99992605 |

The Key has a $5 lifetime and $1 daily internal limit. The ledger is Sub2API's configured billing calculation; the upstream account's actual financial statement was not independently reconciled.

## Authenticated Web integration

The production public portal is `https://petanything.net/astra/`. An isolated test account using the same deployed web server and actual board through WireGuard verified:

- Unauthenticated TokenHub request rejected with HTTP 401; authenticated but unbound account rejected with HTTP 403.
- Bound owner sees the above Windows request and masked Key metadata through `/api/tokenhub` HTTP 200.
- New Key created through the Web endpoint (ID 2), disabling via `key.update` verified, and temporary testing Key then deleted. No extra inference or paid request was required.
- All 94 TypeScript project tests passed. The cloud portal and native services remained online.

## Network conditions and known limitation

The AX210 wireless driver faulted and the board was power-cycled at the owner's direction. After that PCIe enumerated `8086:2725`, but `iwlwifi` probe reported `HW_REV=0xFFFFFFFF`, `error -5`; a bounded rebind failed as well. `wlan0` is absent. No claim of current AP connectivity is made. The board's wired path and WireGuard remain healthy.

For the real Windows demo, the Mac only coordinated SSH. Windows went over the local private network `192.168.1.193 → 192.168.1.192:18084` (Kali) → `10.42.76.124:18084` (RK3576). The Kali user systemd unit `astra-tokenhub-windows-relay.service` is source-restricted to Windows and forwards only the model API TCP port; memory 32 MiB, CPU 20%, RuntimeMaxSec=7200. It was needed because a temporary direct route from Windows to the board was not permitted by the existing Kali forwarding. The temporary route was removed. The relay must be running for the current Windows Pi endpoint; after wireless repair, change its base URL to `http://10.77.0.1:18084/v1` and stop the temporary relay with `systemctl --user stop astra-tokenhub-windows-relay` on Kali. No plaintext credential is included here.
