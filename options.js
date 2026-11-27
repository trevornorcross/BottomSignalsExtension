// Options page: store the API URL + token, request permission to reach that
// host, and let the member test the connection.

const SETTINGS_KEY = "bs_settings";

const $ = (id) => document.getElementById(id);
const baseUrlEl = $("baseUrl");
const tokenEl = $("token");
const statusEl = $("status");

function showStatus(kind, text) {
  statusEl.className = "status show " + kind;
  statusEl.textContent = text;
}

function normalizeUrl(raw) {
  const v = (raw || "").trim().replace(/\/+$/, "");
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u;
  } catch {
    return null;
  }
}

async function load() {
  const got = await chrome.storage.local.get(SETTINGS_KEY);
  const s = got[SETTINGS_KEY] || {};
  baseUrlEl.value = s.baseUrl || "";
  tokenEl.value = s.token || "";
}

async function save() {
  const u = normalizeUrl(baseUrlEl.value);
  const token = (tokenEl.value || "").trim();
  if (!u) {
    showStatus("err", "That API URL doesn't look valid. It should look like https://owners.yourdomain.com");
    return;
  }
  if (!token) {
    showStatus("err", "Paste the token from /extension.");
    return;
  }

  // Ask for permission to reach this host (optional host permission, granted on
  // this click — a user gesture, which Chrome requires).
  const origins = [u.origin + "/*"];
  let granted = false;
  try {
    granted = await chrome.permissions.request({ origins });
  } catch (e) {
    showStatus("err", "Couldn't request permission: " + (e.message || e));
    return;
  }
  if (!granted) {
    showStatus("err", "Permission to reach " + u.origin + " was denied, so the extension can't fetch from it.");
    return;
  }

  await chrome.storage.local.set({ [SETTINGS_KEY]: { baseUrl: u.origin + u.pathname.replace(/\/+$/, ""), token } });
  showStatus("info", "Saved. Testing connection…");
  await test();
}

async function test() {
  showStatus("info", "Contacting your StackBot…");
  let res;
  try {
    res = await chrome.runtime.sendMessage({ type: "refresh" });
  } catch (e) {
    showStatus("err", "Background error: " + (e.message || e));
    return;
  }
  if (!res) {
    showStatus("err", "No response from the background worker. Try reloading the extension.");
    return;
  }
  switch (res.status) {
    case "ok":
      showStatus("ok", `Connected ✓  ${res.ownerCount} owners · ${res.walletCount} wallets loaded.`);
      break;
    case "unauthorized":
      showStatus("err", "Token rejected (401). Get a fresh one with /extension in Telegram.");
      break;
    case "no_permission":
      showStatus("err", "Host permission missing — click Save & connect again and allow it.");
      break;
    case "unconfigured":
      showStatus("err", "Fill in both the API URL and the token first.");
      break;
    default:
      showStatus("err", res.error || "Couldn't reach the API.");
  }
}

$("save").addEventListener("click", save);
$("test").addEventListener("click", test);
$("toggleToken").addEventListener("click", (e) => {
  e.preventDefault();
  const showing = tokenEl.type === "text";
  tokenEl.type = showing ? "password" : "text";
  e.target.textContent = showing ? "show" : "hide";
});

load();
