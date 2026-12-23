const $ = id => document.getElementById(id);
let mode = "login";
async function api(path, payload) {
  const res = await fetch("./api/" + path, payload === undefined ? {} : {
    method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "请求失败");
  return data;
}
function show(data) {
  $("auth").hidden = Boolean(data);
  $("dashboard").hidden = !data;
  if (!data) return;
  $("welcome").textContent = "你好，" + data.username;
  $("bind-form").hidden = Boolean(data.device);
  $("device").hidden = !data.device;
  if (data.device) {
    $("device-id").textContent = data.device.id;
    $("device-status").textContent = data.device.online ? "● 在线" : "○ 离线";
    $("device-time").textContent = data.device.lastSeen ? "最近在线 " + new Date(data.device.lastSeen).toLocaleString() : "等待设备连接";
    $("telemetry").textContent = JSON.stringify(data.device.status || {}, null, 2);
  }
}
function setMode(next) {
  mode = next;
  $("login-tab").classList.toggle("active", mode === "login");
  $("register-tab").classList.toggle("active", mode === "register");
  $("submit").textContent = mode === "login" ? "登录" : "创建账号";
  $("auth-form").password.autocomplete = mode === "login" ? "current-password" : "new-password";
  $("message").textContent = "";
}
$("login-tab").onclick = () => setMode("login");
$("register-tab").onclick = () => setMode("register");
async function handle(operation) {
  $("message").textContent = "";
  try { await operation(); } catch (e) { $("message").textContent = e.message; }
}
$("auth-form").onsubmit = e => {
  e.preventDefault();
  const values = Object.fromEntries(new FormData(e.target));
  $("submit").disabled = true;
  handle(async () => { show(await api(mode, values)); e.target.reset(); }).finally(() => $("submit").disabled = false);
};
$("bind-form").onsubmit = e => {
  e.preventDefault();
  handle(async () => { show(await api("bind", Object.fromEntries(new FormData(e.target)))); e.target.reset(); });
};
$("logout").onclick = () => handle(async () => { await api("logout", {}); show(null); });
$("refresh").onclick = () => handle(async () => show(await api("session")));
api("session").then(show).catch(() => show(null));
