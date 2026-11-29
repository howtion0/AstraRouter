/* Exercises the exact header compiled into the kernel candidate, not a Python model. */
#include <assert.h>
#include <stdio.h>
#include <limits.h>
#include "../source/drivers/net/wireless/intel/iwlwifi/mvm/csi-reassembly.h"
int main(void)
{
 struct iwl_csi_reassembly s = {0};
 unsigned int i;
 assert(!iwl_csi_write_size_valid(0, 512));
 assert(iwl_csi_write_size_valid(1, 512));
 assert(iwl_csi_write_size_valid(511, 512));
 assert(!iwl_csi_write_size_valid(512, 512));
 assert(!iwl_csi_reassembly_begin(&s, 0));
 assert(!iwl_csi_reassembly_begin(&s, IWL_CSI_MAX_HEADER_BYTES + 1));
 assert(iwl_csi_reassembly_add(&s, 1, 1, 16, 16, 7, 9) == -1); /* no header */
 assert(iwl_csi_reassembly_begin(&s, 272));
 for (i = 1; i <= 16; i++)
  assert(iwl_csi_reassembly_add(&s, 16, i, 100, 100, 7, 9) == (i == 16 ? 1 : 0));
 assert(s.bytes == 1600 && s.next == 17);
 assert(iwl_csi_reassembly_add(&s, 17, 17, 100, 100, 7, 9) == -1);
 assert(!s.active);
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 3, 1, 100, 100, 7, 9) == 0);
 assert(iwl_csi_reassembly_add(&s, 3, 3, 100, 100, 7, 9) == -1); /* missing middle */
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 2, 1, 100, 100, 7, 9) == 0);
 assert(iwl_csi_reassembly_add(&s, 2, 1, 100, 100, 7, 9) == -1); /* duplicate */
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 2, 2, 100, 100, 7, 9) == -1); /* out of order */
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 2, 1, 100, 100, 7, 9) == 0);
 assert(iwl_csi_reassembly_add(&s, 3, 2, 100, 100, 7, 9) == -1); /* num changes */
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 1, 1, 0, 100, 7, 9) == -1);
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 1, 1, 101, 100, 7, 9) == -1);
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 1, 1, UINT_MAX, UINT_MAX, 7, 9) == -1);
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 2, 1, 30000, 30000, 7, 9) == 0);
 assert(iwl_csi_reassembly_add(&s, 2, 2, 30000, 30000, 7, 9) == 1);
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 2, 1, 30000, 30000, 7, 9) == 0);
 assert(iwl_csi_reassembly_add(&s, 2, 2, 30001, 30001, 7, 9) == -1);
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 2, 1, 100, 100, 7, 9) == 0);
 assert(iwl_csi_reassembly_begin(&s, 288)); /* new header resets partial */
 assert(s.bytes == 0 && s.next == 1 && s.expected == 0 && s.header_bytes == 288);
 iwl_csi_reassembly_reset(&s); /* same reset used by disable/restart/expiry/free */
 assert(!s.active && !s.bytes && !s.next);
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 2, 1, 100, 100, 7, 9) == 0);
 assert(iwl_csi_reassembly_add(&s, 2, 2, 100, 100, 8, 9) == -1); /* token mismatch */
 assert(iwl_csi_reassembly_begin(&s, 272));
 assert(iwl_csi_reassembly_add(&s, 2, 1, 100, 100, 7, 9) == 0);
 assert(iwl_csi_reassembly_add(&s, 2, 2, 100, 100, 7, 10) == -1); /* seq mismatch */
 puts("PASS: exact C reassembly/header/write-size boundary tests; no hardware CSI claimed");
 return 0;
}
