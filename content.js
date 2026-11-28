// Content script: label wallet addresses on TaoStats with their /owner name.
//
// Strategy: TaoStats renders each wallet in a list as a link to
// /account/<full-ss58>, but only shows a truncated address. We read the FULL
// address from the link href (reliable), look it up in the cached owners map,
// and inject a small blue "pill" right after the address — styled to sit
// natively in TaoStats' dark UI (see content.css). A truncated-text fallback
// covers the rare cell that shows an address without a link.

(() => {
  const OWNERS_KEY = "bs_owners";
  const PILL_CLASS = "bs-owner-pill";
  const DONE_ATTR = "data-bs-labeled";
  // Bittensor ss58: 48 chars, base58 (no 0 O I l), starts with 5.
  const SS58 = "5[1-9A-HJ-NP-Za-km-z]{47}";
  const SS58_RE = new RegExp(SS58);
  const ACCOUNT_HREF_RE = new RegExp("/account/(" + SS58 + ")");
  const TRUNC_RE = /^(5[1-9A-HJ-NP-Za-km-z]{3,})\.{2,}([1-9A-HJ-NP-Za-km-z]{3,})$/;

  let fullMap = {};       // address -> { name, archived }
  let truncList = [];     // [{ prefix, suffix, name, archived, address }]

  function rebuildIndex(wallets) {
    fullMap = wallets || {};
    truncList = Object.keys(fullMap).map((addr) => ({
      address: addr,
      prefix: addr.slice(0, 8),
      suffix: addr.slice(-8),
      name: fullMap[addr].name,
      archived: !!fullMap[addr].archived,
    }));
  }

  function lookupFull(addr) {
    return fullMap[addr] || null;
  }

  function lookupTrunc(text) {
    const m = TRUNC_RE.exec(text.trim());
    if (!m) return null;
    const [, pre, suf] = m;
    const hits = truncList.filter(
      (e) => e.address.startsWith(pre) && e.address.endsWith(suf)
    );
    // Only label when it's unambiguous.
    return hits.length === 1 ? hits[0] : null;
  }

  function makePill(info) {
    const pill = document.createElement("span");
    pill.className = PILL_CLASS + (info.archived ? " " + PILL_CLASS + "--archived" : "");
    pill.textContent = info.name;
    pill.title = "Bottom Signals owner" + (info.archived ? " (archived wallet)" : "") + ": " + info.name;
    pill.setAttribute("data-bs-owner", info.name);
    return pill;
  }

  // True if `text` is an address the way TaoStats shows it (truncated 5xx…yyy or
  // a full ss58) — as opposed to a tag name like "Sheik". Lets us tell the
  // address link apart from the tag-chip / avatar links that sit next to it and
  // ALSO point at /account/<addr>.
  function looksLikeAddress(text) {
    const t = (text || "").trim();
    if (!t) return false;
    if (TRUNC_RE.test(t)) return true;
    return SS58_RE.test(t) && t.replace(/\s/g, "").length <= 60;
  }

  // The row (or nearest container) an element belongs to — used to keep one pill
  // per wallet per row even when the row has several /account links.
  function rowOf(el) {
    return (el.closest && el.closest('tr, li, [role="row"]')) || el.parentElement || el;
  }

  function alreadyLabeled(el, addr) {
    const row = rowOf(el);
    return !!(
      row.querySelector &&
      row.querySelector("." + PILL_CLASS + '[data-bs-addr="' + addr + '"]')
    );
  }

  // Insert one pill right after `el` — but never a second for the same wallet in
  // the same row (the row may link the address more than once).
  function placePill(el, info, addr) {
    if (alreadyLabeled(el, addr)) return false;
    const pill = makePill(info);
    pill.setAttribute("data-bs-addr", addr);
    el.insertAdjacentElement("afterend", pill);
    return true;
  }

  function labelLinks(root) {
    const links = root.querySelectorAll('a[href*="/account/"]:not([' + DONE_ATTR + "])");
    links.forEach((a) => {
      a.setAttribute(DONE_ATTR, "1");
      const href = a.getAttribute("href") || "";
      const m = ACCOUNT_HREF_RE.exec(href);
      if (!m) return;
      // Only the link that DISPLAYS the address, not the tag-chip/avatar links
      // in the same row that also resolve to /account/<addr>.
      if (!looksLikeAddress(a.textContent)) return;
      const info = lookupFull(m[1]);
      if (info) placePill(a, info, m[1]);
    });
  }

  // Fallback: short address shown as plain text (no /account link). We only look
  // at small leaf elements whose entire text is a truncated address, to stay
  // cheap and avoid touching unrelated content.
  function labelTruncated(root) {
    const candidates = root.querySelectorAll("span, td, div, p, code");
    candidates.forEach((el) => {
      if (el.hasAttribute(DONE_ATTR)) return;
      if (el.children.length !== 0) return; // leaf only
      if (el.closest('a[href*="/account/"]')) return; // handled by labelLinks
      const text = el.textContent || "";
      if (text.length > 80 || text.indexOf("..") === -1) return;
      if (!SS58_RE.test(text) && !/\.{2,}/.test(text)) return;
      el.setAttribute(DONE_ATTR, "1");
      const info = lookupTrunc(text);
      if (info) placePill(el, info, info.address);
    });
  }

  function scan(root) {
    if (!root || truncList.length === 0) return;
    try {
      labelLinks(root);
      labelTruncated(root);
    } catch (e) {
      // Never let a DOM quirk break the page.
      console.debug("[bottom-signals] scan error", e);
    }
  }

  // Remove all injected pills and clear the done-markers so a fresh data set
  // (rename/revoke/new owner) re-labels cleanly.
  function reset() {
    document.querySelectorAll("." + PILL_CLASS).forEach((p) => p.remove());
    document.querySelectorAll("[" + DONE_ATTR + "]").forEach((el) => el.removeAttribute(DONE_ATTR));
  }

  // --- wiring ---------------------------------------------------------------

  let pending = null;
  function scheduleScan() {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      scan(document.body);
    }, 250);
  }

  const observer = new MutationObserver(() => scheduleScan());

  function start() {
    observer.observe(document.documentElement, { childList: true, subtree: true });
    scan(document.body);
  }

  // Load the cached owners map, then start; re-index + re-scan when it changes.
  chrome.storage.local.get(OWNERS_KEY).then((got) => {
    const data = got[OWNERS_KEY];
    if (data && data.wallets) rebuildIndex(data.wallets);
    start();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[OWNERS_KEY]) {
      const next = changes[OWNERS_KEY].newValue;
      if (next && next.wallets) {
        rebuildIndex(next.wallets);
        reset();
        scheduleScan();
      }
    }
  });
})();
