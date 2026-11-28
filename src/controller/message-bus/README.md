# 有界生产消费总线

`Bus` 在同一个 Node 进程中缓存 Envelope，`publish()` 只验证、复制并入队，不直接调用消费者。每个消费者独立串行处理，消费者之间使用 `setImmediate` 调度；FIFO 指每个消费者看到的入队次序，不承诺不同消费者完成的先后次序。

```ts
const bus = new Bus();
const unsubscribe = bus.subscribe('scheduler', ['worker.wake'], async (event, signal) => {
  // 验证持久 wake 文件和预算，signal 用于合作式停止。
});
const receipt = bus.publish(envelope);
if (!receipt.accepted) { /* 明确处理 receipt.reason，不静默丢弃 */ }
const report = await bus.close({ drain: true, timeoutMs: 5000 });
```

Envelope 字段为 `id/type/source/createdAt/payload`，可选 `target/correlationId`；字符串、深度、节点数和序列化字节均有限制。单条最多16 KiB，总交付数最多128、序列化计费字节最多256 KiB、默认每消费者32。待处理计数包括正在执行的 handler；广播按每份交付计费。消息深复制并递归冻结，生产者不能在入队后修改消费者看到的数据。

`subscribe(id, types, handler)` 支持精确类型或 `*`。消息有 target 时仅投给同 id 消费者。广播原子接受：任一目标队列满则整次拒绝，不会部分投递。没有订阅者时返回 `no_subscribers`；关闭后返回 `closed`。收到 accepted 只代表已入队，不代表业务执行成功。

`stats()` 返回 accepted/rejected/delivered/failed、队列字节和消费者状态，deadLetters 只保留最多32条失败元数据，无原消息 payload 或异常内容。handler 失败不无限重试；unsubscribe 会将未执行消息记作失败并请求取消正在执行的 handler。

`close()` 默认排空队列，超时或 `drain:false` 则丢弃待处理消息并记失败，向当前 handler 的 AbortSignal 发停止信号。JavaScript 无法强制终止任意异步函数；若消费者不合作，close 返回 `drained:false,pending>0`，该工作的资源仍计入限制。总线是内存缓存，不是断电持久队列，付费云请求仍使用现有持久 wake 队列。
