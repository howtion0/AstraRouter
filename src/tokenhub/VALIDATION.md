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

## Initial network conditions (subsequently recovered)

The AX210 wireless driver faulted and the board was power-cycled at the owner's direction. After that PCIe enumerated `8086:2725`, but `iwlwifi` probe reported `HW_REV=0xFFFFFFFF`, `error -5`; a bounded rebind failed as well. `wlan0` is absent. No claim of current AP connectivity is made. The board's wired path and WireGuard remain healthy.

For the real Windows demo, the Mac only coordinated SSH. Windows went over the local private network `192.168.1.193 → 192.168.1.192:18084` (Kali) → `10.42.76.124:18084` (RK3576). The Kali user systemd unit `astra-tokenhub-windows-relay.service` is source-restricted to Windows and forwards only the model API TCP port; memory 32 MiB, CPU 20%, RuntimeMaxSec=7200. It was needed because a temporary direct route from Windows to the board was not permitted by the existing Kali forwarding. The temporary route was removed. The relay was required only for that initial test. It was subsequently stopped and the Windows Pi endpoint changed directly to the AstraRouter AP, as verified below. No plaintext credential is included here.

## Direct AX210 AP retest — 00:30 CST

The AX210 initially had a zero hardware bridge bus-number register and zero BAR address. PCIe remove/rescan restored the bridge bus assignment and BAR, but firmware initialization timed out and MSI interrupts were absent. A host controller reprobe and FW72/FW71 driver probes alone did not restore wireless service. After the owner performed a complete cold power cycle, the stock `iwlwifi`/`iwlmvm` loaded official FW71 `71.058653f6.0`, MSI activity returned, and `wlan0` appeared. FW72 was saved in `/var/lib/astra-ap-repair/`. AP startup required a scoped hostapd disable/enable because an earlier overlapping lnxrouter cleanup had taken the kernel interface down.

Windows joined `AstraRouter-Test` (BSSID `6c:4c:e2:10:13:e1`) and obtained DHCP `10.77.0.152`, gateway `10.77.0.1`. The Kali tokenhub relay was stopped and port 18084 was no longer listening there. Pi's model endpoint was changed to `http://10.77.0.1:18084/v1`. A scheduled test using the existing issued Key returned **ASTRA_DIRECT_WIFI_OK**, exit 0. The board reported Windows's station authorized, and the Sub2API Web ledger returned request ID 2, model `deepseek-flash`, 187 input tokens, 8 output tokens, 256 cache-read tokens (451 total), internal cost `$0.000033618`, duration 5552 ms. Cumulative totals after both tests: 2 requests, 905 tokens, `$0.000107568` internal cost.

A subsequent Controller restart applied a private, per-service `/run/astra-router-shm` (0700) directory and AP readiness/process lifecycle fixes. Windows re-associated to the same BSSID and address; authenticated `/v1/models` directly on the board returned HTTP 200. The scheduled Windows test task was removed and Pi's default Astra provider remains pointed to the AP. The native TokenHub services stayed active. The board's existing wired Internet uplink remains routed via Kali; the Windows-to-TokenHub request does not pass through Kali. CSI acquisition was not tested in this AP-only retest.

## Kali wired retest — 00:43 CST

After a brief loss of the home uplink, Kali SSH recovered at `192.168.1.192`, board Ethernet remained `10.42.76.124`, and the board's AP was still up with the Windows client authorized. For a separate actual wired test, Kali obtained its own limited diagnostic Key, directly accessed `http://10.42.76.124:18084/v1/models` (HTTP 200) and made a real DeepSeek non-streaming chat request. It returned `KALI_TOKENHUB_OK`, HTTP 200, client elapsed 683 ms. The board ledger recorded request ID 3, Key ID 3, 40 input and 26 output tokens (66 total), internal cost `$0.00002160`, gateway duration 617 ms. Cumulative totals at this snapshot: 3 requests, 971 tokens. The diagnostic Key was disabled after the test. The cloud tunnel and public control panel resumed automatically; the former Kali API relay remains stopped.

## Complete Android and Windows AP test — 00:48–00:49 CST

ADB connected a Xiaomi Android phone to `AstraRouter-Test` with cellular data disabled. The phone could reach the public HTTPS portal and made an actual DeepSeek request directly against the board API using independent diagnostic Key 4. `ANDROID_TOKENHUB_OK` returned; request 4 recorded 40 input + 27 output tokens, 534 ms duration and $0.00002220 internal cost. The diagnostic Key was disabled after testing. Windows Pi CLI repeated its direct Wi-Fi streaming call and returned `ASTRA_FULL_WIN_OK`; request 5 recorded 186 input + 8 output + 256 cache-read tokens (450 total), 534 ms duration, $0.000033468 internal cost. The board ledger totaled 5 real calls, 1,488 tokens and $0.000184836 internal cost. Authenticated cloud Web key creation, disabling and deletion were retested against the actual board. See the [complete integration report](../../docs/evidence/integration/full-demo-20261224.md).
