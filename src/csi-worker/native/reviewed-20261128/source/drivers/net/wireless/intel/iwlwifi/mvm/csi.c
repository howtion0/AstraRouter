// SPDX-License-Identifier: GPL-2.0 OR BSD-3-Clause
/* Narrow IAX CSI ABI port; unchanged Intel regulatory and AP paths. */
#include <linux/nl80211-vnd-intel.h>
#include <linux/capability.h>
#include <linux/mm.h>
#include <linux/etherdevice.h>
#include <net/netlink.h>
#include <net/net_namespace.h>
#include <net/cfg80211.h>
#include "mvm.h"
#include "fw/api/datapath.h"
#include "fw/api/location.h"
#include "fw/api/commands.h"
#define IWL_MVM_VENDOR_CMD_CSI_EVENT 0x24
#define IWL_MVM_VENDOR_ATTR_CSI_HDR 0x4d
#define IWL_MVM_VENDOR_ATTR_CSI_DATA 0x4e
static LIST_HEAD(csi_device_list);
static DEFINE_SPINLOCK(csi_device_list_lock);

static int iwl_mvm_csi_netlink_notifier(struct notifier_block *nb,
 unsigned long state, void *arg)
{
 struct netlink_notify *notify = arg;
 struct iwl_mvm *mvm;
 if (state != NETLINK_URELEASE || notify->protocol != NETLINK_GENERIC ||
     !net_eq(notify->net, &init_net))
  return NOTIFY_DONE;
 spin_lock_bh(&csi_device_list_lock);
 list_for_each_entry(mvm, &csi_device_list, csi_list) {
  if (net_eq(notify->net, wiphy_net(mvm->hw->wiphy)) &&
      mvm->csi_portid == notify->portid)
   mvm->csi_portid = 0;
 }
 spin_unlock_bh(&csi_device_list_lock);
 return NOTIFY_OK;
}
static struct notifier_block csi_notifier = {
 .notifier_call = iwl_mvm_csi_netlink_notifier,
};
int iwl_mvm_csi_module_init(void)
{
 int ret = iwl_mvm_csi_control_module_init();
 if (ret)
  return ret;
 ret = netlink_register_notifier(&csi_notifier);
 if (ret)
  iwl_mvm_csi_control_module_exit();
 return ret;
}
void iwl_mvm_csi_module_exit(void)
{
 netlink_unregister_notifier(&csi_notifier);
 iwl_mvm_csi_control_module_exit();
}
int iwl_mvm_csi_config_ver(struct iwl_mvm *mvm)
{
 int version;
 if (fw_has_capa(&mvm->fw->ucode_capa, IWL_UCODE_TLV_CAPA_CSI_REPORTING_V2))
  version = 2;
 else if (fw_has_capa(&mvm->fw->ucode_capa, IWL_UCODE_TLV_CAPA_CSI_REPORTING))
  version = 1;
 else
  return 0;
 /* IAX selects command layout by capability. Reject an explicit conflict. */
 return iwl_fw_lookup_cmd_ver(mvm->fw,
  WIDE_ID(DATA_PATH_GROUP, CHEST_COLLECTOR_FILTER_CONFIG_CMD), version) == version ? version : 0;
}
int iwl_mvm_csi_chunk_ver(struct iwl_mvm *mvm)
{
 int version;
 if (!iwl_mvm_csi_config_ver(mvm))
  return 0;
 /* Notification and command versions are independent. IAX defaults this to 1. */
 version = iwl_fw_lookup_notif_ver(mvm->fw, LOCATION_GROUP, CSI_CHUNKS_NOTIFICATION, 1);
 return version == 1 || version == 2 ? version : 0;
}
static int iwl_mvm_vendor_csi_register(struct wiphy *wiphy,
 struct wireless_dev *wdev, const void *data, int data_len)
{
 struct iwl_mvm *mvm = IWL_MAC80211_GET_MVM(wiphy_to_ieee80211_hw(wiphy));
 unsigned int portid;
 int ret = 0;
 /* This experimental ABI is deliberately restricted to the initial netns. */
 if (!net_eq(wiphy_net(wiphy), &init_net))
  return -EOPNOTSUPP;
 if (!ns_capable(wiphy_net(wiphy)->user_ns, CAP_NET_ADMIN))
  return -EPERM;
 if (!iwl_mvm_csi_chunk_ver(mvm))
  return -EOPNOTSUPP;
 if (data_len)
  return -EINVAL;
 portid = cfg80211_vendor_cmd_get_sender(wiphy);
 if (!portid)
  return -EINVAL;
 spin_lock_bh(&csi_device_list_lock);
 if (mvm->csi_shutting_down || list_empty(&mvm->csi_list))
  ret = -ENODEV;
 else if (mvm->csi_portid && mvm->csi_portid != portid)
  ret = -EBUSY;
 else
  mvm->csi_portid = portid;
 spin_unlock_bh(&csi_device_list_lock);
 return ret;
}
static const struct wiphy_vendor_command csi_commands[] = {
 { .info = { .vendor_id = INTEL_OUI, .subcmd = IWL_MVM_VENDOR_CMD_CSI_EVENT },
   .doit = iwl_mvm_vendor_csi_register, .policy = VENDOR_CMD_RAW_DATA },
};
static const struct nl80211_vendor_cmd_info csi_events[] = {
 { .vendor_id = INTEL_OUI, .subcmd = IWL_MVM_VENDOR_CMD_CSI_EVENT },
};
/* Command table is set before wiphy registration; list insertion is later. */
void iwl_mvm_csi_vendor_cmds_register(struct iwl_mvm *mvm)
{
 mvm->hw->wiphy->vendor_commands = csi_commands;
 mvm->hw->wiphy->n_vendor_commands = ARRAY_SIZE(csi_commands);
 mvm->hw->wiphy->vendor_events = csi_events;
 mvm->hw->wiphy->n_vendor_events = ARRAY_SIZE(csi_events);
}
static void iwl_mvm_csi_free_pages(struct iwl_mvm *mvm)
{
 unsigned int i;
 for (i = 0; i < ARRAY_SIZE(mvm->csi_data_entries); i++) {
  struct iwl_csi_data_buffer *b = &mvm->csi_data_entries[i];
  if (b->page)
   __free_pages(b->page, b->page_order);
  memset(b, 0, sizeof(*b));
 }
 iwl_csi_reassembly_reset(&mvm->csi_reassembly);
}
void iwl_mvm_csi_reset(struct iwl_mvm *mvm)
{
 lockdep_assert_held(&mvm->mutex);
 cancel_delayed_work(&mvm->csi_expiry);
 iwl_mvm_csi_free_pages(mvm);
}
static void iwl_mvm_csi_expire(struct work_struct *work)
{
 struct iwl_mvm *mvm = container_of(to_delayed_work(work), struct iwl_mvm, csi_expiry);
 mutex_lock(&mvm->mutex);
 if (mvm->csi_reassembly.active && !mvm->csi_shutting_down) {
  if (time_after_eq(jiffies, mvm->csi_deadline)) {
   mvm->csi_expired++;
   iwl_mvm_csi_free_pages(mvm);
  }
  else
   mod_delayed_work(system_wq, &mvm->csi_expiry, mvm->csi_deadline - jiffies);
 }
 mutex_unlock(&mvm->mutex);
}
/* Called immediately after the device mutex initialization. */
void iwl_mvm_csi_init(struct iwl_mvm *mvm)
{
 INIT_LIST_HEAD(&mvm->csi_list);
 INIT_DELAYED_WORK(&mvm->csi_expiry, iwl_mvm_csi_expire);
 mvm->csi_initialized = true;
 mvm->csi_cfg.flags = IWL_CHANNEL_ESTIMATION_TIMER | IWL_CHANNEL_ESTIMATION_COUNTER;
 mvm->csi_cfg.timer = 2000000;
 mvm->csi_cfg.count = 16;
 mvm->csi_cfg.frame_types = U64_MAX;
}
/* Called only after successful ieee80211_register_hw. */
void iwl_mvm_csi_device_register(struct iwl_mvm *mvm)
{
 spin_lock_bh(&csi_device_list_lock);
 if (list_empty(&mvm->csi_list))
  list_add_tail(&mvm->csi_list, &csi_device_list);
 spin_unlock_bh(&csi_device_list_lock);
 iwl_mvm_csi_control_register(mvm);
}
void iwl_mvm_csi_free(struct iwl_mvm *mvm)
{
 if (!mvm->csi_initialized)
  return;
 /* Remove protected debugfs operations before releasing the device. */
 iwl_mvm_csi_control_remove(mvm);
 mutex_lock(&mvm->mutex);
 mvm->csi_cfg.flags &= ~IWL_CHANNEL_ESTIMATION_ENABLE;
 spin_lock_bh(&csi_device_list_lock);
 mvm->csi_shutting_down = true;
 mvm->csi_portid = 0;
 if (!list_empty(&mvm->csi_list))
  list_del_init(&mvm->csi_list);
 spin_unlock_bh(&csi_device_list_lock);
 mutex_unlock(&mvm->mutex);
 cancel_delayed_work_sync(&mvm->csi_expiry);
 mutex_lock(&mvm->mutex);
 iwl_mvm_csi_free_pages(mvm);
 mutex_unlock(&mvm->mutex);
 mvm->csi_initialized = false;
}
void iwl_mvm_csi_restart(struct iwl_mvm *mvm)
{
 lockdep_assert_held(&mvm->mutex);
 /* Firmware recovery is fail-closed: a new explicit enable is required. */
 mvm->csi_cfg.flags &= ~IWL_CHANNEL_ESTIMATION_ENABLE;
 iwl_mvm_csi_reset(mvm);
}
static bool iwl_mvm_csi_packet_valid(struct iwl_rx_cmd_buffer *rxb)
{
 size_t bytes, remaining;
 struct iwl_rx_packet *pkt;
 if (!rxb->_page || rxb->_offset < 0 || rxb->_rx_page_order >= MAX_ORDER)
  return false;
 bytes = PAGE_SIZE << rxb->_rx_page_order;
 if ((size_t)rxb->_offset > bytes)
  return false;
 remaining = bytes - rxb->_offset;
 if (remaining < sizeof(*pkt))
  return false;
 pkt = rxb_addr(rxb);
 return iwl_rx_packet_len(pkt) >= sizeof(pkt->hdr) &&
        iwl_rx_packet_len(pkt) <= remaining - sizeof(pkt->len_n_flags);
}
static void iwl_mvm_csi_steal(struct iwl_mvm *mvm, unsigned int idx,
 struct iwl_rx_cmd_buffer *rxb)
{
 mvm->csi_data_entries[idx].page = rxb_steal_page(rxb);
 mvm->csi_data_entries[idx].page_order = rxb->_rx_page_order;
 mvm->csi_data_entries[idx].offset = rxb->_offset;
}
void iwl_mvm_rx_csi_header(struct iwl_mvm *mvm, struct iwl_rx_cmd_buffer *rxb)
{
 u32 len;
 lockdep_assert_held(&mvm->mutex);
 if (!(mvm->csi_cfg.flags & IWL_CHANNEL_ESTIMATION_ENABLE) ||
     !iwl_mvm_csi_chunk_ver(mvm) || mvm->csi_shutting_down)
  return;
 mvm->csi_headers++;
 iwl_mvm_csi_reset(mvm);
 if (!iwl_mvm_csi_packet_valid(rxb))
  return;
 len = iwl_rx_packet_payload_len(rxb_addr(rxb));
 if (!iwl_csi_reassembly_begin(&mvm->csi_reassembly, len))
  return;
 iwl_mvm_csi_steal(mvm, 0, rxb);
 mvm->csi_deadline = jiffies + msecs_to_jiffies(IWL_CSI_PARTIAL_TIMEOUT_MS);
 mod_delayed_work(system_wq, &mvm->csi_expiry, msecs_to_jiffies(IWL_CSI_PARTIAL_TIMEOUT_MS));
}
static void iwl_mvm_csi_complete(struct iwl_mvm *mvm)
{
 struct iwl_csi_reassembly *s = &mvm->csi_reassembly;
 struct iwl_rx_packet *hdr;
 struct sk_buff *msg;
 struct nlattr *attr;
 unsigned int i, portid, total = 0;
 u8 *pos;
 if (!s->active || !s->expected || s->next != s->expected + 1 ||
     !s->bytes || !mvm->csi_data_entries[0].page)
  goto done;
 spin_lock_bh(&csi_device_list_lock);
 portid = mvm->csi_portid;
 spin_unlock_bh(&csi_device_list_lock);
 if (!portid || !net_eq(wiphy_net(mvm->hw->wiphy), &init_net)) {
  mvm->csi_no_subscriber++;
  goto done;
 }
 /* Validate all retained lengths again before allocating or copying. */
 for (i = 1; i <= s->expected; i++) {
  struct iwl_csi_data_buffer *b = &mvm->csi_data_entries[i];
  struct iwl_rx_packet *pkt;
  struct iwl_csi_chunk_notification *chunk;
  u32 size, length;
  if (!b->page)
   goto done;
  pkt = page_address(b->page) + b->offset;
  chunk = (void *)pkt->data;
  length = iwl_rx_packet_payload_len(pkt);
  if (length < sizeof(*chunk))
   goto done;
  size = le32_to_cpu(chunk->size);
  if (!size || size > length - sizeof(*chunk) || size > IWL_CSI_MAX_DATA_BYTES - total)
   goto done;
  total += size;
 }
 if (total != s->bytes)
  goto done;
 hdr = page_address(mvm->csi_data_entries[0].page) + mvm->csi_data_entries[0].offset;
 if (iwl_rx_packet_payload_len(hdr) != s->header_bytes)
  goto done;
 msg = cfg80211_vendor_event_alloc_ucast(mvm->hw->wiphy, NULL, portid,
  100 + s->header_bytes + total, 0, GFP_KERNEL);
 if (!msg)
  goto done;
 if (nla_put(msg, IWL_MVM_VENDOR_ATTR_CSI_HDR, s->header_bytes, hdr->data))
  goto free_skb;
 attr = nla_reserve(msg, IWL_MVM_VENDOR_ATTR_CSI_DATA, total);
 if (!attr)
  goto free_skb;
 pos = nla_data(attr);
 for (i = 1; i <= s->expected; i++) {
  struct iwl_csi_data_buffer *b = &mvm->csi_data_entries[i];
  struct iwl_rx_packet *pkt = page_address(b->page) + b->offset;
  struct iwl_csi_chunk_notification *chunk = (void *)pkt->data;
  u32 size = le32_to_cpu(chunk->size);
  memcpy(pos, chunk->data, size);
  pos += size;
 }
 cfg80211_vendor_event(msg, GFP_KERNEL);
 mvm->csi_sent++;
 goto done;
free_skb:
 kfree_skb(msg);
done:
 iwl_mvm_csi_reset(mvm);
}
void iwl_mvm_rx_csi_chunk(struct iwl_mvm *mvm, struct iwl_rx_cmd_buffer *rxb)
{
 struct iwl_rx_packet *pkt;
 struct iwl_csi_chunk_notification *chunk;
 u32 len, num, idx;
 int version, result;
 u16 ctl;
 lockdep_assert_held(&mvm->mutex);
 if (!(mvm->csi_cfg.flags & IWL_CHANNEL_ESTIMATION_ENABLE) || mvm->csi_shutting_down)
  return;
 mvm->csi_chunks++;
 if (!iwl_mvm_csi_packet_valid(rxb))
  goto invalid;
 pkt = rxb_addr(rxb);
 chunk = (void *)pkt->data;
 len = iwl_rx_packet_payload_len(pkt);
 version = iwl_mvm_csi_chunk_ver(mvm);
 if (!version || len < sizeof(*chunk))
  goto invalid;
 if (mvm->csi_reassembly.active && time_after_eq(jiffies, mvm->csi_deadline)) {
  mvm->csi_expired++;
  goto invalid;
 }
 ctl = le16_to_cpu(chunk->ctl);
 num = ctl & (version == 1 ? IWL_CSI_CHUNK_CTL_NUM_MASK_VER_1 : IWL_CSI_CHUNK_CTL_NUM_MASK_VER_2);
 idx = ((ctl & (version == 1 ? IWL_CSI_CHUNK_CTL_IDX_MASK_VER_1 : IWL_CSI_CHUNK_CTL_IDX_MASK_VER_2)) >> (version == 1 ? 2 : 8)) + 1;
 if (mvm->csi_reassembly.expected &&
     (mvm->csi_reassembly.token != le32_to_cpu(chunk->token) ||
      mvm->csi_reassembly.seq != le16_to_cpu(chunk->seq)))
  mvm->csi_identity_mismatch++;
 result = iwl_csi_reassembly_add(&mvm->csi_reassembly, num, idx,
  le32_to_cpu(chunk->size), len - sizeof(*chunk),
  le32_to_cpu(chunk->token), le16_to_cpu(chunk->seq));
 if (result < 0)
  goto invalid;
 /* Validated idx is 1..16 inclusive; entry 0 is the header. */
 iwl_mvm_csi_steal(mvm, idx, rxb);
 if (result == 1)
  iwl_mvm_csi_complete(mvm);
 return;
invalid:
 mvm->csi_invalid++;
 iwl_mvm_csi_reset(mvm);
}
int iwl_mvm_send_csi_cmd(struct iwl_mvm *mvm)
{
 struct iwl_channel_estimation_cfg cfg = {
  .flags = cpu_to_le32(mvm->csi_cfg.flags),
  .timer = cpu_to_le32(mvm->csi_cfg.timer),
  .count = cpu_to_le32(mvm->csi_cfg.count),
  .frame_types = cpu_to_le64(mvm->csi_cfg.frame_types),
  .rate_n_flags_val = cpu_to_le32(mvm->csi_cfg.rate_n_flags_val),
  .rate_n_flags_mask = cpu_to_le32(mvm->csi_cfg.rate_n_flags_mask),
  .min_time_between_collection = cpu_to_le32(mvm->csi_cfg.interval),
  .num_filter_addrs = cpu_to_le32(mvm->csi_cfg.num_filter_addrs),
 };
 unsigned int i, size = sizeof(cfg);
 int version = iwl_mvm_csi_config_ver(mvm);
 lockdep_assert_held(&mvm->mutex);
 if (!version || mvm->csi_cfg.num_filter_addrs > IWL_NUM_CHANNEL_ESTIMATION_FILTER_ADDRS)
  return -EOPNOTSUPP;
 for (i = 0; i < mvm->csi_cfg.num_filter_addrs; i++)
  ether_addr_copy(cfg.filter_addrs[i].addr, mvm->csi_cfg.filter_addrs[i].addr);
 if (version == 1)
  size = sizeof(struct iwl_channel_estimation_cfg_v1);
 return iwl_mvm_send_cmd_pdu(mvm,
  WIDE_ID(DATA_PATH_GROUP, CHEST_COLLECTOR_FILTER_CONFIG_CMD), 0, size, &cfg);
}
