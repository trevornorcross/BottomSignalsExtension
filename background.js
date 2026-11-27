// Background service worker: fetch the owners map from the member's StackBot
// (Loki) on a schedule and on demand, and cache it for the content script.
//
// Nothing here is Bottom-Signals-specific at build time — the endpoint URL and
// token are whatever the member pasted into Options, so each person points the
// same extension at their own private StackBot.

const SETTINGS_KEY = "bs_settings"; // { baseUrl, token }
const OWNERS_KEY = "bs_owners";     // { wallets, ownerCount, walletCount, fetchedAt, status, error }
const ALARM = "bs-refresh";
const REFRESH_MINUTES = 15;

async function getSettings() {
  const got = await chrome.storage.local.get(SETTINGS_KEY);
  return got[SETTINGS_KEY] || { baseUrl: "", token: "" };
}

async function setOwners(patch) {
  const got = await chrome.storage.local.get(OWNERS_KEY);
  const prev = got[OWNERS_KEY] || {};
  await chrome.storage.local.set({ [OWNERS_KEY]: { ...prev, ...patch } });
}

function originPattern(baseUrl) {
  try {
    return new URL(baseUrl).origin + "/*";
  } catch {
    return null;
  }
}

async function hasHostPermission(baseUrl) {
  const pattern = originPattern(baseUrl);
  if (!pattern) return false;
  try {
    return await chrome.permissions.contains({ origins: [pattern] });
  } catch {
    return false;
  }
}

// Fetch /owners.json and cache it. Returns the resulting status object.
async function refreshOwners() {
  const { baseUrl, token } = await getSettings();
  if (!baseUrl || !token) {
    const status = { status: "unconfigured", error: "Set the API URL and token in Options." };
    await setOwners(status);
    return status;
  }
  if (!(await hasHostPermission(baseUrl))) {
    const status = {
      status: "no_permission",
      error: "Permission to reach this URL hasn't been granted. Re-save it in Options.",
    };
    await setOwners(status);
    return status;
  }

  const url = baseUrl.replace(/\/+$/, "") + "/owners.json";
  try {
    const resp = await fetch(url, {
      method: "GET",
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
    });
    if (resp.status === 401) {
      const status = { status: "unauthorized", error: "Token rejected (401). Get a fresh one with /extension." };
      await setOwners(status);
      return status;
    }
    if (!resp.ok) {
      const status = { status: "error", error: "Server returned HTTP " + resp.status + "." };
      await setOwners(status);
      return status;
    }
    const data = await resp.json();
    const wallets = (data && data.wallets) || {};
    const status = {
      wallets,
      ownerCount: data.owner_count || 0,
      walletCount: data.wallet_count || Object.keys(wallets).length,
      fetchedAt: Date.now(),
      status: "ok",
      error: null,
    };
    await setOwners(status);
    return status;
  } catch (e) {
    const status = { status: "error", error: "Couldn't reach the API: " + (e && e.message ? e.message : e) };
    await setOwners(status);
    return status;
  }
}

// --- lifecycle ---------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM, { periodInMinutes: REFRESH_MINUTES });
  refreshOwners();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(ALARM, { periodInMinutes: REFRESH_MINUTES });
  refreshOwners();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) refreshOwners();
});

// Re-fetch as soon as the member changes their settings.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[SETTINGS_KEY]) refreshOwners();
});

// Options / popup can ask for an immediate refresh or the current status.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "refresh") {
    refreshOwners().then(sendResponse);
    return true; // async
  }
  if (msg && msg.type === "getStatus") {
    chrome.storage.local.get(OWNERS_KEY).then((got) => sendResponse(got[OWNERS_KEY] || { status: "unconfigured" }));
    return true;
  }
  return false;
});
