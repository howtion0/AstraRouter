// SPDX-License-Identifier: GPL-2.0 OR BSD-3-Clause
/* CSI-only control plane, independent of MAC80211_DEBUGFS/IWLWIFI_DEBUGFS. */
#include <linux/debugfs.h>
#include <linux/etherdevice.h>
#include <linux/module.h>
#include <linux/uaccess.h>
#include "mvm.h"
static struct dentry *csi_root;
static const char * const csi_fields[] = {
 "enabled", "count", "timeout", "frame_types", "interval", "addresses",
 "rate_n_flags_val", "rate_n_flags_mask", "protocol_version", "stats",
};
static ssize_t csi_read(struct file *file, char __user *user, size_t count, loff_t *pos)
{
 struct iwl_mvm *mvm = file->private_data;
 const char *name = file->f_path.dentry->d_name.name;
 char buf[512];
 int len = 0, i;
 mutex_lock(&mvm->mutex);
 if (mvm->csi_shutting_down) {
  mutex_unlock(&mvm->mutex);
  return -ENODEV;
 }
 if (!strcmp(name, "stats"))
  len = scnprintf(buf, sizeof(buf), "headers=%llu chunks=%llu invalid=%llu identity_mismatch=%llu expired=%llu sent=%llu no_subscriber=%llu\n",
   mvm->csi_headers, mvm->csi_chunks, mvm->csi_invalid, mvm->csi_identity_mismatch,
   mvm->csi_expired, mvm->csi_sent, mvm->csi_no_subscriber);
 else if (!strcmp(name, "enabled"))
  len = scnprintf(buf, sizeof(buf), "%u\n", !!(mvm->csi_cfg.flags & IWL_CHANNEL_ESTIMATION_ENABLE));
 else if (!strcmp(name, "count"))
  len = scnprintf(buf, sizeof(buf), "%u\n", mvm->csi_cfg.count);
 else if (!strcmp(name, "timeout"))
  len = scnprintf(buf, sizeof(buf), "%u\n", mvm->csi_cfg.timer);
 else if (!strcmp(name, "frame_types"))
  len = scnprintf(buf, sizeof(buf), "0x%llx\n", mvm->csi_cfg.frame_types);
 else if (!strcmp(name, "interval"))
  len = scnprintf(buf, sizeof(buf), "%u\n", mvm->csi_cfg.interval);
 else if (!strcmp(name, "rate_n_flags_val"))
  len = scnprintf(buf, sizeof(buf), "0x%x\n", mvm->csi_cfg.rate_n_flags_val);
 else if (!strcmp(name, "rate_n_flags_mask"))
  len = scnprintf(buf, sizeof(buf), "0x%x\n", mvm->csi_cfg.rate_n_flags_mask);
 else if (!strcmp(name, "protocol_version"))
  len = scnprintf(buf, sizeof(buf), "%d\n", iwl_mvm_csi_chunk_ver(mvm));
 else if (!strcmp(name, "addresses"))
  for (i = 0; i < mvm->csi_cfg.num_filter_addrs; i++)
   len += scnprintf(buf + len, sizeof(buf) - len, "%pM\n", mvm->csi_cfg.filter_addrs[i].addr);
 mutex_unlock(&mvm->mutex);
 return simple_read_from_buffer(user, count, pos, buf, len);
}
static ssize_t csi_write(struct file *file, const char __user *user, size_t count, loff_t *pos)
{
 struct iwl_mvm *mvm = file->private_data;
 const char *name = file->f_path.dentry->d_name.name;
 char buf[512], *text;
 u64 value;
 u32 old_flags;
 int ret = 0;
 bool enable;
 if (!iwl_csi_write_size_valid(count, sizeof(buf)))
  return -EINVAL;
 if (copy_from_user(buf, user, count))
  return -EFAULT;
 if (memchr(buf, '\0', count))
  return -EINVAL;
 buf[count] = '\0';
 text = strim(buf);
 mutex_lock(&mvm->mutex);
 if (mvm->csi_shutting_down || !iwl_mvm_csi_chunk_ver(mvm)) {
  ret = -ENODEV;
  goto out;
 }
 if (!strcmp(name, "enabled")) {
  ret = kstrtobool(text, &enable);
  if (ret)
   goto out;
  if (enable && !iwl_mvm_firmware_running(mvm)) {
   ret = -EHOSTDOWN;
   goto out;
  }
  if (enable && (mvm->csi_cfg.rate_n_flags_val & ~mvm->csi_cfg.rate_n_flags_mask)) {
   ret = -EINVAL;
   goto out;
  }
  old_flags = mvm->csi_cfg.flags;
  mvm->csi_cfg.flags &= ~IWL_CHANNEL_ESTIMATION_ENABLE;
  if (enable)
   mvm->csi_cfg.flags |= IWL_CHANNEL_ESTIMATION_ENABLE;
  if (iwl_mvm_firmware_running(mvm))
   ret = iwl_mvm_send_csi_cmd(mvm);
  if (ret)
   mvm->csi_cfg.flags = old_flags;
  else
   iwl_mvm_csi_reset(mvm);
  goto out;
 }
 /* Reconfiguration is staged only while disabled, all fields under one mutex. */
 if (mvm->csi_cfg.flags & IWL_CHANNEL_ESTIMATION_ENABLE) {
  ret = -EBUSY;
  goto out;
 }
 if (!strcmp(name, "addresses")) {
  struct { u8 addr[ETH_ALEN] __aligned(2); } addresses[IWL_NUM_CHANNEL_ESTIMATION_FILTER_ADDRS];
  unsigned int n = 0;
  char *entry, *cursor = text;
  if (iwl_mvm_csi_config_ver(mvm) < 2) { ret = -EOPNOTSUPP; goto out; }
  while ((entry = strsep(&cursor, " \t\n"))) {
   if (!*entry)
    continue;
   if (n == ARRAY_SIZE(addresses) || strlen(entry) != 17 || !mac_pton(entry, addresses[n].addr)) {
    ret = -EINVAL;
    goto out;
   }
   n++;
  }
  memset(mvm->csi_cfg.filter_addrs, 0, sizeof(mvm->csi_cfg.filter_addrs));
  memcpy(mvm->csi_cfg.filter_addrs, addresses, n * sizeof(addresses[0]));
  mvm->csi_cfg.num_filter_addrs = n;
  goto out;
 }
 ret = kstrtou64(text, 0, &value);
 if (ret)
  goto out;
 if (!strcmp(name, "frame_types")) {
  if (!value) { ret = -ERANGE; goto out; }
  mvm->csi_cfg.frame_types = value;
 } else if (value > U32_MAX) {
  ret = -ERANGE;
 } else if (!strcmp(name, "count")) {
  if (!value || value > 1024) { ret = -ERANGE; goto out; }
  mvm->csi_cfg.count = value;
  mvm->csi_cfg.flags |= IWL_CHANNEL_ESTIMATION_COUNTER;
 } else if (!strcmp(name, "timeout")) {
  if (value < 1000 || value > 10000000) { ret = -ERANGE; goto out; }
  mvm->csi_cfg.timer = value;
  mvm->csi_cfg.flags |= IWL_CHANNEL_ESTIMATION_TIMER;
 } else if (!strcmp(name, "interval")) {
  if (iwl_mvm_csi_config_ver(mvm) < 2) { ret = -EOPNOTSUPP; goto out; }
  mvm->csi_cfg.interval = value;
  if (value) mvm->csi_cfg.flags |= IWL_CHANNEL_ESTIMATION_INTERVAL;
  else mvm->csi_cfg.flags &= ~IWL_CHANNEL_ESTIMATION_INTERVAL;
 } else if (!strcmp(name, "rate_n_flags_val")) {
  mvm->csi_cfg.rate_n_flags_val = value;
 } else if (!strcmp(name, "rate_n_flags_mask")) {
  mvm->csi_cfg.rate_n_flags_mask = value;
 } else {
  ret = -EPERM;
 }
out:
 mutex_unlock(&mvm->mutex);
 return ret ? ret : count;
}
static const struct file_operations csi_fops = {
 .owner = THIS_MODULE, .open = simple_open,
 .read = csi_read, .write = csi_write, .llseek = default_llseek,
};
int iwl_mvm_csi_control_module_init(void)
{
 csi_root = debugfs_create_dir("iwl-csi", NULL);
 return IS_ERR(csi_root) ? PTR_ERR(csi_root) : (csi_root ? 0 : -ENOMEM);
}
void iwl_mvm_csi_control_module_exit(void)
{
 debugfs_remove_recursive(csi_root);
 csi_root = NULL;
}
void iwl_mvm_csi_control_register(struct iwl_mvm *mvm)
{
 unsigned int i;
 if (!iwl_mvm_csi_chunk_ver(mvm))
  return;
 mvm->csi_debugfs = debugfs_create_dir(wiphy_name(mvm->hw->wiphy), csi_root);
 if (IS_ERR_OR_NULL(mvm->csi_debugfs)) {
  mvm->csi_debugfs = NULL;
  IWL_ERR(mvm, "CSI control directory unavailable\n");
  return;
 }
 for (i = 0; i < ARRAY_SIZE(csi_fields); i++) {
  struct dentry *entry = debugfs_create_file(csi_fields[i],
   (!strcmp(csi_fields[i], "protocol_version") || !strcmp(csi_fields[i], "stats")) ? 0400 : 0600,
   mvm->csi_debugfs, mvm, &csi_fops);
  if (IS_ERR_OR_NULL(entry)) {
   debugfs_remove_recursive(mvm->csi_debugfs);
   mvm->csi_debugfs = NULL;
   IWL_ERR(mvm, "CSI control files unavailable\n");
   return;
  }
 }
}
void iwl_mvm_csi_control_remove(struct iwl_mvm *mvm)
{
 debugfs_remove_recursive(mvm->csi_debugfs);
 mvm->csi_debugfs = NULL;
}
