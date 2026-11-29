# Unmodified upstream dependency

Project: https://github.com/garywill/linux-router
Pinned source: https://github.com/garywill/linux-router/blob/70c73efda0270ee76fa2ea9fb6ed12c255d01678/lnxrouter
License: https://github.com/garywill/linux-router/blob/70c73efda0270ee76fa2ea9fb6ed12c255d01678/LICENSE
Version: 0.8.2; accessed 2026-11-28 Asia/Taipei.
SHA256: `f3c3c30cbfaf411cafa72094c0bb9bfa4b9e1979b0b0581914c7a98edfbb7480` (locally computed, not vendor-signed).

The byte-identical script and its license are now checked into `upstream/linux-router/` for reproducibility. The installer verifies the pinned hash and installs `/opt/astra-router/vendor/lnxrouter`. This Bash program is source code executed directly; it has no separate compilation step. The earlier Mac cache remains an optional override.

`deploy/run-router.sh` is our adapter: reads the private password into a non-exported Bash variable then sources the original script. This pinned revision preserves PASSPHRASE; upgrading requires rechecking that behavior. No password is passed through command arguments. A per-service bind mount maps private root-owned `/var/lib/astra-router/shm` (0700) to `/dev/shm`, preventing upstream's readable generated configuration from being exposed to other local users. Do not run the adapter outside the configured service namespace.
