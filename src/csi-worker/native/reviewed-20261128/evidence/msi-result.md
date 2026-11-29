# MSI diagnostic — 2026-11-29

NOT A CSI CAPTURE PASS. Candidate core was loaded with opt-in disable_msix=1, but firmware initialization under the deliberately controlled temporary stock-MVM/candidate-core window failed before PHY readiness. The first precise error was `Timeout waiting for PNVM load!`, then `Failed to start RT ucode: -110` and `Failed to run INIT ucode: -110`. No candidate-MVM capture or active PCI-mode readback was reached, so this does not establish that a successful MSI CSI session ran.

The bounded readiness gate aborted. Independent rollback verified unchanged stock module hashes, original wrapper, actual stock firmware 72.a764baac.0, amsdu_size=0, MSI disabled/MSI-X enabled, diagnostic parameter absent, and active original runtime/AP. The completed rollback timer was stopped. No firmware files, boot configuration, persistent modprobe settings or management routes were changed.

Core/module audit evidence is adjacent. Matching symbols/vermagic and unchanged shared headers reduce known incompatibilities but are not an ABI proof; CONFIG_MODVERSIONS is absent. Full kernel diagnostic remains in private local evidence; only selected failure lines are included here.
