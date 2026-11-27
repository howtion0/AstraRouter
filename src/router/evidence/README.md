# Board validation — 2026-11-28 Asia/Taipei

These records are standalone diagnostic evidence, not measurements of the final unified Worker controller. `astra-router.service` was subsequently stopped and disabled so the controller can own port 18001.

- `board-build.log`: board TypeScript compilation, five passing tests, original upstream checksum verification.
- `http-proof.jsonl`: actual authenticated HTTP checks; configuration restored disabled; absent wireless hardware rejects AP activation.
- `board-runtime.log`: original upstream version/hash, private namespace `/dev/shm` permissions, matching installed/built JS hashes, RSS/PSS/cgroup usage, process journal, existing default route and RKLLM service status.

Latest snapshot: RSS 53.76 MiB, PSS 51.78 MiB, cgroup MemoryCurrent 18.29 MiB, Swap 0. Prior request-time RSS reached ~58.7 MiB. Different accounting of mapped executable pages means cgroup usage must not be reported as total process RSS. The under-50 MiB goal is not achieved and AP daemons were not running.

WiFi AP, wireless DHCP, NAT forwarding, captive portal/mobile provisioning, transparent proxy, and CSI/FTM remain unverified or unimplemented. No wireless hardware exists on the board; no live eth0 settings or existing RKLLM service were changed. No reboot was performed.

An initial HTTP check immediately after service restart encountered connection refused before Node was listening; a subsequent readiness check and the recorded full API checks passed. Installer now waits at most five seconds for readiness. A wrapper --version diagnostic initially lacked its input credential file; the successful diagnostic used a temporary test-only password file, removed afterwards. No production credentials are in these logs.
