const $ = (id) => document.getElementById(id);

const LABELS = {
  ok: ["ok", "Connected"],
  unauthorized: ["err", "Token rejected"],
  no_permission: ["warn", "Needs permission"],
  unconfigured: ["warn", "Not set up"],
  error: ["err", "Error"],
};

function ago(ts) {
  if (!ts) return "—";
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return s + "s ago";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  return Math.floor(s / 86400) + "d ago";
}

function render(data) {
  data = data || { status: "unconfigured" };
  const [cls, label] = LABELS[data.status] || ["warn", data.status || "unknown"];
  $("state").innerHTML = `<span class="dot ${cls}"></span>${label}`;
  $("owners").textContent = data.ownerCount != null ? data.ownerCount : "—";
  $("wallets").textContent = data.walletCount != null ? data.walletCount : "—";
  $("updated").textContent = ago(data.fetchedAt);
  $("msg").textContent = data.status === "ok" ? "" : (data.error || "");
}

async function load() {
  const res = await chrome.runtime.sendMessage({ type: "getStatus" });
  render(res);
}

$("refresh").addEventListener("click", async () => {
  $("state").innerHTML = `<span class="dot warn"></span>Refreshing…`;
  const res = await chrome.runtime.sendMessage({ type: "refresh" });
  render(res);
});

$("options").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

load();
