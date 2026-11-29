# Pure monitor role control — 2026-11-29

Continuous CSI remains NOT VERIFIED: exactly one raw CSI event was received (272-byte header, 896-byte data) while the controlled Kali STA sent 300 directed 1200-byte pings over 15.178 seconds to its existing local gateway, all 300 answered. Board wlan0 was temporarily pure monitor on channel 11 / HT20 with explicit flags none. CSI source address filter matched the privately stored Kali wlan0 address. No packet payload capture, frequency scan, otherbss flag, Kali networking changes or credential transfer occurred. This maintenance window stopped the board AP; it is NOT an AP+CSI coexistence test.

First attempt ended EBUSY before collection because NetworkManager reattached to newly created wlan0. Retry explicitly released only wlan0 from NetworkManager, verified P2P-device absence, then switched role. The original NM-managed value and original AP runtime state were recorded. No global NetworkManager stop or unrelated process termination occurred.

Counters: common/header 1, common/chunks 4; queued/dispatched 5; short, allocation failure, purge, malformed and RSS CSI counts zero. Successful enable flags 0x9, interval 10000 us; host cutoff after 10.045816428 seconds, final flags 0x8 and command rc 0. Data remains raw pending independent decoder confirmation. One event does not satisfy sustained collection.

Rollback restored stock MVM, unchanged stock module hashes/wrapper, firmware 72.a764baac.0, amsdu_size 0, and AP channel 6 / 2437 MHz. astra-runtime active; completed rollback timer stopped. Candidate core was not loaded in this trial. Raw sample remains private, SHA256 c4d5ba3697e497b87faa950ca72a292a7bb28fad4196a5f0cbe94071b243b861.
