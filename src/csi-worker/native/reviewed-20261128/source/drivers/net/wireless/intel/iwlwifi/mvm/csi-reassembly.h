/* SPDX-License-Identifier: GPL-2.0 OR BSD-3-Clause */
#ifndef IWL_CSI_REASSEMBLY_H
#define IWL_CSI_REASSEMBLY_H
#ifdef __KERNEL__
#include <linux/types.h>
#else
#include <stdbool.h>
#include <stdint.h>
typedef uint32_t u32;
#endif
/* Each NLA has a u16 length including its header. Keep well below 65535. */
#define IWL_CSI_MAX_CHUNKS 16
#define IWL_CSI_MAX_HEADER_BYTES 4096U
#define IWL_CSI_MAX_DATA_BYTES 60000U
#define IWL_CSI_PARTIAL_TIMEOUT_MS 1000
struct iwl_csi_reassembly {
 u32 expected, next, bytes, header_bytes, token, seq;
 bool active;
};
static inline void iwl_csi_reassembly_reset(struct iwl_csi_reassembly *s)
{
 s->expected = 0; s->next = 0; s->bytes = 0;
 s->header_bytes = 0; s->token = 0; s->seq = 0; s->active = false;
}
static inline bool iwl_csi_write_size_valid(unsigned long count, unsigned long capacity)
{
 return count > 0 && count < capacity;
}
static inline bool iwl_csi_reassembly_begin(struct iwl_csi_reassembly *s, u32 header_bytes)
{
 iwl_csi_reassembly_reset(s);
 if (!header_bytes || header_bytes > IWL_CSI_MAX_HEADER_BYTES)
  return false;
 s->active = true; s->next = 1; s->header_bytes = header_bytes;
 return true;
}
/* -1 malformed => discard entire collection, 0 more expected, 1 complete. */
static inline int iwl_csi_reassembly_add(struct iwl_csi_reassembly *s,
 u32 num, u32 idx, u32 size, u32 available, u32 token, u32 seq)
{
 if (!s->active || !num || num > IWL_CSI_MAX_CHUNKS || !idx ||
     idx > num || idx != s->next || (s->expected && num != s->expected) ||
     (s->expected && (token != s->token || seq != s->seq)) ||
     !size || size > available || s->bytes > IWL_CSI_MAX_DATA_BYTES ||
     size > IWL_CSI_MAX_DATA_BYTES - s->bytes) {
  iwl_csi_reassembly_reset(s);
  return -1;
 }
 /* Conservative identity equality: field semantics still need real-sample validation.
  * This rejects observable mismatches; it does not prove header/chunk association. */
 s->token = token; s->seq = seq;
 s->expected = num; s->next++; s->bytes += size;
 return idx == num ? 1 : 0;
}
#endif
