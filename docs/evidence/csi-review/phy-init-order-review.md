# PHY configuration ordering review — 2026-11-29

**Exclude as a useful AX210 CSI experiment: the relevant function is a no-op for this exact target.** No code or board changes made.

Fixed vendor/candidate `pcie/drv.c:638` maps PCI 8086:2725, subsystem device 0024 to `iwlax210_2ax_cfg_ty_gf_a0`. `cfg/22000.c:763` defines that object through IWL_DEVICE_AX210 and IWL_DEVICE_22000_COMMON. Independently expanded both macro bodies in vendor and fixed IAX trees: none initializes tx_with_siso_diversity, so static initialization sets it false. The explicit true initializers in this file belong to other configurations, not this AX210 object. `mvm/mvm.h:1393–1396` identifies family AX210 as unified firmware (family >=22000).

Candidate `mvm/fw.c:632–634` therefore returns 0 from iwl_send_phy_cfg_cmd before constructing or sending a firmware command. Fixed IAX `mvm/fw.c:576–583` has the same early return, with an optional DEBUG_OVERRIDES exception. The target build does not implement/enable that backport debug override path. Moving an effective no-op cannot alter this target's PHY programming or continuous CSI behavior.

Actual code difference: IAX unified initialization sends PHY configuration at fw.c:765 after NVM_ACCESS_COMPLETE and before INIT_COMPLETE wait; IAX iwl_mvm_up:1682–1690 sends it later only for non-unified firmware. Vendor unified init has no call at this point and iwl_mvm_up:1490 calls the function unconditionally. For the selected unified, non-SISO target both paths perform no PHY command.

If ported generically, this would be a local MVM-only edit (forward declaration or function relocation, new checked call with goto error to remove notification waiter, and skip later duplicate unified call), retaining the mutex already asserted at unified init. It is not warranted here and must not be implemented as a CSI fix. No firmware-version gate can turn this target's no-op into evidence; bypassing the guard would be a different and unjustified functional change.

Sources: fixed IAX commit 20d21a7fe4dda39d2bb5b3b01d693fe2182cfb21; fixed LubanCat kernel commit 1eb5e0460564d8092d039e1ea817a7be35900ffd. Local full-source copies inspected directly.
