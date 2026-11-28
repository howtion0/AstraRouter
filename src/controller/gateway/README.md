# 消息网关与显式原生进程扩展

`normalizeDeviceMessage(input, authenticatedSource)` 仅接受 `device.status`、`csi.summary`、`device.alert`。身份取自已经认证的传输端，输出 source 为 `device:<identity>`，输入自报 source/target 不生效。各类型 payload 白名单校验，kind<=80、summary<=800；CSI 只允许统计摘要，不收矩阵或转发报文。此函数本身不完成 HTTP 认证。

`workerMessage(name, input)` 将工作线程的 ready/status/wake/result/diagnostic 转为 `worker.*`，source 固定为 `worker:<name>`。payload 对应字段为：ready 基本元数据；status 的 data；wake 的 request；result 的状态/建议文本/模型与耗用；diagnostic 的 kind/summary/code。request 仅表示已有持久队列通知，调度器仍须检查有效期和调用预算。未支持类型被拒绝，不会产生工具或 shell 调用。

## 可选原生插件

`gateway/stdio.ts` 提供 `ExternalProcessAdapter`，没有任何默认启动实例。注册只能由受信任代码完成；没有接受 HTTP 任意 command 的入口。TypeScript 扩展仍使用 Worker，此适配器直接启动 node/nodejs 或 shell/env/sudo 会被拒绝。

```ts
// 仅说明注册方式；此示例不会自动运行，路径也不代表已安装。
const registration = {
  id: 'sensor-v2', executable: '/opt/astra-native/sensor',
  args: ['--jsonl'], inputTypes: ['device.poll'],
};
// const adapter = new ExternalProcessAdapter(registration, bus);
// bus.subscribe('process:sensor-v2', ['device.poll'], async event => {
//   const receipt = adapter.send(event);
//   if (!receipt.accepted) throw Error(receipt.reason);
// });
// await adapter.start(abortSignal);
```

接口为 `start(signal?)`、`send(Envelope):Receipt`、`status()`、`stop():Promise<void>`。stdin/stdout 是 JSONL Envelope：发送只接受注册的 inputTypes；输出仅接三类设备摘要消息，再将 source 改为 `process:<注册id>`，通过 bus.publish 交给消费者。子进程不会用自身报文冒充 controller。

单行最多16 KiB，输出每秒最多32行；stdin待发送最多32条/256 KiB，包含未完成的 write。拒绝或非法消息明确计数；输出超限、协议错误或总线背压会停止自己的插件进程，调用方可从 lastError 得知原因，不会静默吞掉后继续运行。stderr只计字节并排空，不写潜在凭据内容。

原生插件在 POSIX 独立进程组内启动，shell:false，不继承主进程凭据环境；stop/abort 先 SIGTERM，1.5秒后强制回收，父进程退出时也清理该组后代。当前 Windows 子进程树管理未实现，因此在 Windows 会显式拒绝启动。默认未提供自动重启策略，避免故障无限重试。

测试实际使用系统 Python fixture 验证 JSONL 往返、身份重写、退出/abort、非法输出和速率/长度限制；这是传输层验证，不表示任何新的硬件插件已经实现。
