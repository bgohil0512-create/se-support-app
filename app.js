// ==========================================
// TSE SUPPORT APP - FINAL MASTER APP.JS (v7)
// ==========================================
const API_URL = "https://script.google.com/macros/s/AKfycby0ARNN_MgSL7IgeNuVsROQP1BD-6S1CbnctXiJC-HbQQCTdUpoaIOujQTy3wW5m8vxPw/exec";

const KEY_USER = "TSE_USER";
const KEY_DEVICE = "TSE_DEVICE_ID";
const KEY_DARK = "TSE_DARK_MODE";

let APP = {
  lastUpdate: "",
  config: {},
  role: "TSE",
  perms: null,
  raw: null,
  suggested: [],
  analytics: {
    dealerMap: {},
    modelPriceMap: {},
    riskList: [],
    totalStockValue: 0,
    distStockValue: 0,
    totalOutstanding: 0,
    riskCount: 0
  }
};

const COMBO_DATA = { suggDealer: [], dealer: [], model: [] };
let currentSuggList = [];
let outFilterMode = "risk";
let dosSubFilter = "all";
let filteredActData = [], actPage = 1, actPerPage = 50;
let filteredUpData = [], upPage = 1, upPerPage = 50;
let adminUsersCache = [];
let debounceTimer = null;
let currentScreen = "home";

// --- HELPERS ---
function normKey(val) {
  return String(val || "").trim().toUpperCase().replace(/\s+/g, "");
}
function fmtINR(n) {
  const num = Number(n) || 0;
  return (num < 0 ? "-" : "") + "₹" + Math.abs(Math.round(num)).toLocaleString("en-IN");
}
function fmtShortINR(n) {
  const abs = Math.abs(Number(n) || 0);
  const sign = n < 0 ? "-" : "";
  if (abs >= 10000000) return sign + "₹" + (abs / 10000000).toFixed(2) + "Cr";
  if (abs >= 100000) return sign + "₹" + (abs / 100000).toFixed(2) + "L";
  if (abs >= 1000) return sign + "₹" + (abs / 1000).toFixed(1) + "k";
  return sign + "₹" + Math.round(abs);
}
function toYMD(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// --- SEARCHABLE DROPDOWN COMBO ENGINE ---
function getComboEls(type) {
  if (type === "suggDealer") return { input: document.getElementById("suggDealerInput"), list: document.getElementById("suggDealerComboList"), onSelect: filterSuggByDealer };
  if (type === "dealer") return { input: document.getElementById("dealerInput"), list: document.getElementById("dealerComboList"), onSelect: filterDealerTable };
  return { input: document.getElementById("modelInput"), list: document.getElementById("modelComboList"), onSelect: filterModelTable };
}
function openCombo(type) {
  closeAllCombos();
  const { list } = getComboEls(type);
  renderComboItems(type, "");
  list.style.display = "block";
}
function filterCombo(type) {
  const { input, list } = getComboEls(type);
  renderComboItems(type, input.value);
  list.style.display = "block";
}
function renderComboItems(type, query) {
  const { input, list, onSelect } = getComboEls(type);
  const q = String(query || "").trim().toLowerCase();
  const items = (COMBO_DATA[type] || []).filter(item => item.toLowerCase().includes(q));
  list.innerHTML = "";
  if (!items.length) {
    list.innerHTML = `<div class="combo-empty">No Match Found</div>`;
    return;
  }
  items.slice(0, 100).forEach(val => {
    const div = document.createElement("div");
    div.className = "combo-item";
    div.textContent = val;
    div.onclick = function () {
      input.value = val;
      list.style.display = "none";
      onSelect();
    };
    list.appendChild(div);
  });
}
function closeAllCombos() {
  document.querySelectorAll(".combo-list").forEach(el => el.style.display = "none");
}
document.addEventListener("click", function (e) {
  if (!e.target.closest(".combo-wrap")) closeAllCombos();
});

// --- DARK MODE ---
function applySavedTheme() {
  const isDark = localStorage.getItem(KEY_DARK) === "true";
  document.body.classList.toggle("dark-mode", isDark);
  const icon = document.getElementById("darkModeIcon");
  if (icon) icon.innerText = isDark ? "light_mode" : "dark_mode";
}
function toggleDarkMode() {
  const isDark = document.body.classList.toggle("dark-mode");
  localStorage.setItem(KEY_DARK, isDark ? "true" : "false");
  const icon = document.getElementById("darkModeIcon");
  if (icon) icon.innerText = isDark ? "light_mode" : "dark_mode";
}

// --- SEARCH CLEAR (×) ---
function toggleClearX(inputEl) {
  const btn = inputEl.parentElement.querySelector(".clear-x");
  if (btn) btn.style.display = inputEl.value ? "block" : "none";
}
function clearInput(id, callback) {
  const el = document.getElementById(id);
  if (el) { el.value = ""; toggleClearX(el); el.focus(); }
  if (callback) callback();
}

// --- INDEXED DB ---
const DB_NAME = "TSE_APP_DB", STORE_NAME = "cache";
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = e => e.target.result.createObjectStore(STORE_NAME);
    req.onsuccess = e => resolve(e.target.result);
    req.onerror = e => reject(e.target.error);
  });
}
async function dbSet(key, val) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(val, key);
    tx.oncomplete = () => res();
    tx.onerror = e => rej(e.target.error);
  });
}
async function dbGet(key) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => res(req.result);
    req.onerror = e => rej(e.target.error);
  });
}

// --- DEVICE ID & API ---
function getOrCreateDeviceId() {
  let id = localStorage.getItem(KEY_DEVICE);
  if (!id) {
    id = "DEV-" + Date.now().toString(36) + "-" + Math.random().toString(36).substring(2, 10);
    localStorage.setItem(KEY_DEVICE, id);
  }
  return id;
}
function getSavedUser() {
  try { return JSON.parse(localStorage.getItem(KEY_USER)); } catch (e) { return null; }
}
async function callAPI(payload) {
  const params = new URLSearchParams(payload).toString();
  const res = await fetch(`${API_URL}?${params}`);
  return await res.json();
}

// --- MOBILE BACK BUTTON ---
function pushNavState(sectionName) {
  currentScreen = sectionName;
  history.pushState({ screen: sectionName }, "", "#" + sectionName);
}
function lockHomeState() {
  currentScreen = "home";
  history.replaceState({ screen: "home" }, "", "#home");
}
window.addEventListener("popstate", function () {
  closeAllCombos();
  if (document.getElementById("customModal").style.display === "flex") {
    closePopup();
    history.pushState({ screen: currentScreen }, "", "#" + currentScreen);
    return;
  }
  if (currentScreen === "user-form") {
    hideAll();
    currentScreen = "admin-users";
    document.getElementById("admin-users-section").style.display = "flex";
    return;
  }
  if (currentScreen === "target-detail" || currentScreen === "npo") {
    hideAll();
    currentScreen = "target-menu";
    document.getElementById("target-menu-section").style.display = "flex";
    return;
  }
  if (currentScreen !== "home" && currentScreen !== "login") {
    hideAll();
    currentScreen = "home";
    document.getElementById("home-section").style.display = "flex";
    return;
  }
});

// --- INIT ---
window.onload = async function () {
  applySavedTheme();
  const user = getSavedUser();
  if (!user) { showLogin(); return; }

  const cached = await dbGet("app_data");
  if (cached) {
    APP = Object.assign(APP, cached);
    recomputeAll();
    applyButtonVisibility();
    updateFooter();
    updateSummaryStrip();
  }

  document.getElementById("user-greeting").innerText = "Welcome, " + (user.userName || user.userId);
  showHome();

  if (navigator.onLine) {
    smartSync(false);
  } else if (!cached) {
    openPopup("Offline", "Internet connection nathi ane device ma data pan nathi.");
  }
};

function recomputeAll() {
  APP.analytics = computeAnalytics(APP.raw);
  APP.suggested = computeSuggestedOrders(APP.raw, APP.analytics.modelPriceMap);
}

// --- ANALYTICS (DP SHEET FIRST, STOCK AB FALLBACK) ---
function computeAnalytics(raw) {
  const dealerMap = {};
  const modelPriceMap = {};
  let totalStockValue = 0;
  let totalOutstanding = 0;
  let distStockValue = 0;

  if (raw && raw.dpMap) {
    Object.keys(raw.dpMap).forEach(mName => {
      const p = Number(raw.dpMap[mName]) || 0;
      if (p > 0) modelPriceMap[normKey(mName)] = p;
    });
  }

  if (raw && raw.stock && raw.stock.rows) {
    raw.stock.rows.forEach(s => {
      const rawCode = String(s[0] || "").trim();
      const key = normKey(rawCode);
      const name = String(s[1] || "").trim();
      const qty = Number(s[2]) || 0;
      const model = String(s[3] || "").trim();
      const abPrice = Number(s[4]) || 0;
      const mKey = normKey(model);

      if (mKey && !modelPriceMap[mKey] && abPrice > 0) {
        modelPriceMap[mKey] = abPrice;
      }
      const finalPrice = modelPriceMap[mKey] || abPrice || 0;
      const val = qty * finalPrice;
      if (qty > 0) totalStockValue += val;

      if (key) {
        if (!dealerMap[key]) {
          dealerMap[key] = { code: rawCode, name: name || rawCode, stockValue: 0, outstanding: 0, net: 0 };
        }
        if (name) dealerMap[key].name = name;
        dealerMap[key].stockValue += val;
      }
    });
  }

  if (raw && raw.distRows) {
    raw.distRows.forEach(d => {
      const mKey = normKey(d[0]);
      const mQty = Number(d[1]) || 0;
      const dpPrice = modelPriceMap[mKey] || 0;
      distStockValue += (mQty * dpPrice);
    });
  }

  if (raw && raw.outstanding) {
    const outMap = raw.outstanding.map || {};
    const outList = raw.outstanding.list || [];
    const nameByKey = {};
    outList.forEach(item => {
      const k = normKey(item.code);
      if (k && item.name) nameByKey[k] = item.name;
    });

    Object.keys(outMap).forEach(rawCode => {
      const k = normKey(rawCode);
      if (!k) return;
      const amt = Number(outMap[rawCode]) || 0;
      totalOutstanding += amt;
      if (!dealerMap[k]) {
        dealerMap[k] = { code: rawCode, name: nameByKey[k] || rawCode, stockValue: 0, outstanding: 0, net: 0 };
      }
      dealerMap[k].outstanding += amt;
    });
  }

  const riskList = [];
  let riskCount = 0;
  Object.values(dealerMap).forEach(d => {
    d.net = d.stockValue - d.outstanding;
    if (d.net < 0) riskCount++;
    if (d.outstanding > 0 || d.stockValue > 0) riskList.push(d);
  });

  riskList.sort((a, b) => a.net - b.net);
  return { dealerMap, modelPriceMap, riskList, totalStockValue, distStockValue, totalOutstanding, riskCount };
}

function getDealerByName(name) {
  const target = normKey(name);
  return Object.values(APP.analytics.dealerMap).find(d => normKey(d.name) === target) || null;
}

// --- HOME SUMMARY STRIP ---
function updateSummaryStrip() {
  let monthAct = 0;
  let yestAct = 0;

  if (APP.raw && APP.raw.activation && APP.raw.activation.rows) {
    const now = new Date();
    const curYear = now.getFullYear(), curMonth = now.getMonth();
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    const yYear = yest.getFullYear(), yMonth = yest.getMonth(), yDate = yest.getDate();

    APP.raw.activation.rows.forEach(r => {
      const ts = r[4];
      if (!ts) return;
      const dt = new Date(ts);
      if (dt.getFullYear() === curYear && dt.getMonth() === curMonth) monthAct++;
      if (dt.getFullYear() === yYear && dt.getMonth() === yMonth && dt.getDate() === yDate) yestAct++;
    });
  }

  const suggCount = APP.suggested ? APP.suggested.length : 0;
  const distVal = APP.analytics.distStockValue || 0;
  const totalOS = APP.analytics.totalOutstanding || 0;
  const grandTotal = distVal + totalOS;
  const marketVal = APP.analytics.totalStockValue || 0;

  document.getElementById("sumMonthAct").innerText = monthAct;
  document.getElementById("sumYestAct").innerText = yestAct;
  document.getElementById("sumSuggCount").innerText = suggCount;
  document.getElementById("sumRiskCount").innerText = APP.analytics.riskCount || 0;

  document.getElementById("finDistStock").innerText = fmtShortINR(distVal);
  document.getElementById("finTotalOS").innerText = fmtShortINR(totalOS);
  document.getElementById("finGrandTotal").innerText = fmtShortINR(grandTotal);
  document.getElementById("finMarketStock").innerText = fmtShortINR(marketVal);
}

// --- SUGGESTED SUMMARY POPUP ---
function openSuggestedSummary() {
  if (!APP.suggested || !APP.suggested.length) {
    openPopup("Suggested Summary", "Koi order suggestion nathi.");
    return;
  }
  let totalQty = 0, totalAmt = 0;
  const dealerTotals = {};
  APP.suggested.forEach(r => {
    totalQty += Number(r.qty) || 0;
    totalAmt += Number(r.amt) || 0;
    if (!dealerTotals[r.dealer]) dealerTotals[r.dealer] = { qty: 0, amt: 0 };
    dealerTotals[r.dealer].qty += Number(r.qty) || 0;
    dealerTotals[r.dealer].amt += Number(r.amt) || 0;
  });

  const dealerList = Object.entries(dealerTotals).sort((a, b) => b[1].amt - a[1].amt);
  const top5Html = dealerList.slice(0, 5).map(([name, info]) =>
    `<div style="display:flex; justify-content:space-between; font-size:12px; padding:4px 0; border-bottom:1px solid #e2e8f0;">
       <span style="text-align:left; font-weight:600;">${name}</span>
       <span style="font-weight:700; color:#2563eb;">${info.qty} pcs (${fmtShortINR(info.amt)})</span>
     </div>`
  ).join("");

  openPopup("Suggested Order Summary", `
    <div style="text-align:left; font-size:13px; line-height:1.6;">
      <div><strong>Total Dealers:</strong> ${dealerList.length}</div>
      <div><strong>Total Suggested Models:</strong> ${APP.suggested.length}</div>
      <div><strong>Total Suggested Qty:</strong> ${totalQty} pcs</div>
      <div><strong>Est. Total Order Value:</strong> <span style="color:#16a34a; font-weight:800;">${fmtINR(totalAmt)}</span></div>
      <div style="margin-top:10px; font-weight:700;">Top 5 Dealers:</div>
      ${top5Html}
    </div>
  `);
}

function showLogin() { hideAll(); currentScreen = "login"; document.getElementById("login-section").style.display = "flex"; }
function showHome() { hideAll(); document.getElementById("home-section").style.display = "flex"; lockHomeState(); }
function hideAll() {
  closeAllCombos();
  [
    "login-section", "home-section", "suggested-section", "report-section",
    "dealer-section", "model-section", "outstanding-section", "upgrade-section",
    "target-menu-section", "target-detail-section", "npo-section",
    "admin-users-section", "user-form-section"
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = "none";
  });
}

// --- LOGIN ---
async function doLogin() {
  const userId = document.getElementById("loginUserId").value.trim();
  const pin = document.getElementById("loginPin").value.trim();
  if (!userId || !pin) { openPopup("Required", "User ID ane PIN banne nakho."); return; }
  const deviceId = getOrCreateDeviceId();
  showSync("Verifying Device...", "Checking your credentials");
  try {
    const res = await callAPI({ action: "login", userId, pin, deviceId });
    hideSync();
    if (res.status === "ok") {
      APP.role = res.role || "TSE";
      APP.perms = res.perms || null;
      localStorage.setItem(KEY_USER, JSON.stringify({ userId, pin, userName: res.userName }));
      document.getElementById("user-greeting").innerText = "Welcome, " + (res.userName || userId);
      applyButtonVisibility();
      showHome();
      smartSync(true);
    } else {
      openPopup("Access Denied", res.message || "Login failed");
    }
  } catch (e) {
    hideSync(); openPopup("Error", "Server sathe connect nathi thayu.");
  }
}

function confirmLogout() {
  openConfirmPopup("Logout?", "Tame logout karva mago chho?", () => {
    localStorage.removeItem(KEY_USER);
    APP.role = "TSE";
    APP.perms = null;
    showLogin();
  });
}

// --- SMART SYNC ---
async function smartSync(forceDownload = false) {
  const user = getSavedUser();
  if (!user) { showLogin(); return; }
  if (!navigator.onLine) { if (forceDownload) openPopup("Offline", "Internet connection check karo."); return; }

  const deviceId = getOrCreateDeviceId();
  showSync("Checking Server...", "Comparing version for updates");

  try {
    const check = await callAPI({ action: "check", userId: user.userId, pin: user.pin, deviceId });
    if (check.status === "auth_error") {
      hideSync(); localStorage.removeItem(KEY_USER);
      openPopup("Session Blocked", check.message || "Access revoked."); showLogin(); return;
    }

    if (check.status === "ok") {
      APP.config = check.config || {};
      APP.role = check.role || "TSE";
      APP.perms = check.perms || null;
      applyButtonVisibility();

      const serverTime = check.lastUpdate || "";
      const hasNewData = !APP.raw || forceDownload || (serverTime !== APP.lastUpdate);

      if (!hasNewData) {
        APP.lastUpdate = serverTime; updateFooter();
        document.getElementById("sync-status-title").innerText = "You are Up to Date!";
        document.getElementById("sync-status-sub").innerText = "Opening latest data instantly...";
        await dbSet("app_data", {
          lastUpdate: APP.lastUpdate, config: APP.config,
          role: APP.role, perms: APP.perms, raw: APP.raw
        });
        setTimeout(hideSync, 500);
        return;
      }

      document.getElementById("sync-status-title").innerText = "New Data Found!";
      document.getElementById("sync-status-sub").innerText = "Downloading latest updates...";

      const syncRes = await callAPI({ action: "sync", userId: user.userId, pin: user.pin, deviceId });
      if (syncRes.status === "ok") {
        APP.lastUpdate = syncRes.lastUpdate;
        APP.config = syncRes.config || {};
        APP.role = syncRes.role || "TSE";
        APP.perms = syncRes.perms || null;
        APP.raw = syncRes.data;
        recomputeAll();
        await dbSet("app_data", {
          lastUpdate: APP.lastUpdate, config: APP.config,
          role: APP.role, perms: APP.perms, raw: APP.raw
        });
        applyButtonVisibility();
        updateFooter();
        updateSummaryStrip();
        hideSync();
        showToast("Data Updated Successfully!");
      } else {
        hideSync(); openPopup("Sync Error", syncRes.message || "Update failed");
      }
    } else {
      hideSync(); openPopup("Error", check.message || "Check failed");
    }
  } catch (e) {
    hideSync(); if (forceDownload) openPopup("Connection Error", "Server response nathi aavyu.");
  }
}

// --- SUGGESTED ORDER CALCULATION (NO Demo&dp) ---
function computeSuggestedOrders(raw, stockPriceMap) {
  if (!raw || !raw.activation || !raw.stock) return [];
  const smartFilter = (raw.settings && raw.settings.smartFilter) ? raw.settings.smartFilter.toLowerCase() : "all";
  const distSet = new Set(raw.distAvailable || []);

  const limitTime = Date.now() - (30 * 86400000);
  const salesMap = {};
  const dealerNameMap = {};

  raw.activation.rows.forEach(r => {
    const rDate = r[4], code = String(r[5] || "").trim(), model = String(r[3] || "").trim(), name = r[2];
    if (rDate >= limitTime && code && model) {
      const key = code + "|" + model;
      salesMap[key] = (salesMap[key] || 0) + 1;
      if (name) dealerNameMap[code] = String(name);
    }
  });

  const stockMap = {};
  raw.stock.rows.forEach(s => {
    const code = s[0], dName = s[1], qty = Number(s[2]) || 0, model = s[3];
    if (code && model) {
      stockMap[code + "|" + model] = qty;
      if (!dealerNameMap[code] && dName) dealerNameMap[code] = dName;
    }
  });

  const result = [];
  Object.keys(salesMap).forEach(key => {
    const [code, model] = key.split("|");
    const salesCount = salesMap[key] || 0;
    const reqSalesStock = Math.ceil((salesCount / 30) * 15);
    const modelPrice = stockPriceMap[normKey(model)] || 0;
    const currStock = stockMap[key] || 0;
    const finalQty = reqSalesStock - currStock;
    const isDistAvailable = distSet.has(model);

    if (smartFilter === "stock" && !isDistAvailable) return;
    if (finalQty > 0) {
      result.push({
        dealerCode: code,
        dealer: dealerNameMap[code] || code,
        model,
        price: modelPrice,
        qty: finalQty,
        amt: finalQty * modelPrice,
        currStock,
        isDistAvailable
      });
    }
  });

  result.sort((a, b) => a.dealer.localeCompare(b.dealer) || a.model.localeCompare(b.model));
  return result;
}

// --- CONFIG & ROLE-BASED VISIBILITY ---
function applyButtonVisibility() {
  const isAdmin = String(APP.role || "").trim().toLowerCase() === "admin";
  const adminBtn = document.getElementById("btn-admin-users");
  if (adminBtn) adminBtn.style.display = isAdmin ? "flex" : "none";

  const p = APP.perms || {};
  const hasPerms = !!APP.perms;

  const map = {
    "Suggested Order": ["btn-suggested", p.suggested],
    "Activation Report": ["btn-activation", p.activation],
    "Dealer Wise Stock": ["btn-dealer", p.dealer],
    "Model Wise Stock": ["btn-model", p.model],
    "Outstanding Risk": ["btn-risk", p.risk],
    "Target vs Achievement": ["btn-target", p.target],
    "Upgrade Models": ["btn-upgrade", p.upgrade]
  };
  for (const name in map) {
    const [id, allowed] = map[name];
    const el = document.getElementById(id);
    if (!el) continue;
    const globalHide = APP.config && APP.config[name] && String(APP.config[name].status).trim().toLowerCase() === "hide";
    const userHide = hasPerms && allowed === false;
    el.style.display = (globalHide || userHide) ? "none" : "flex";
  }

  const finCard = document.querySelector(".finance-card");
  if (finCard) finCard.style.display = (hasPerms && p.finance === false) ? "none" : "block";
  const sumStrip = document.querySelector(".summary-strip");
  if (sumStrip) sumStrip.style.display = (hasPerms && p.summary === false) ? "none" : "grid";
}

function checkAndGo(btnName, cb) {
  if (!APP.raw) { openPopup("No Data", "Pela data sync kari lo."); return; }
  if (APP.config && APP.config[btnName]) {
    const status = String(APP.config[btnName].status).trim().toLowerCase();
    if (status === "disable") { openPopup("Maintenance", APP.config[btnName].msg || "Feature Disabled"); return; }
    if (status === "hide") return;
  }
  cb();
}
function goBackToHome() {
  if (currentScreen !== "home") {
    history.back();
  } else {
    hideAll();
    document.getElementById("home-section").style.display = "flex";
  }
}
function goBackToTargetMenu() {
  history.back();
}
function updateFooter() {
  const txt = APP.lastUpdate || "Not Synced";
  document.getElementById("footer-update").innerHTML = `<span class="material-icons" style="font-size:13px;">update</span> Last Update: ${txt}`;
}

// --- 1. SUGGESTED ORDER (SEARCHABLE COMBO) ---
function getFormattedOrderText() {
  const dealer = document.getElementById("suggDealerInput").value.trim();
  let total = 0;
  let text = `*Suggested Order*\nDealer: ${dealer}\n------------------\n`;
  currentSuggList.forEach(r => { total += r.amt; text += `${r.model} — Qty: ${r.qty} | ${fmtINR(r.amt)}\n`; });
  text += `------------------\n*Total Est. Value: ${fmtINR(total)}*`;
  return text;
}
function openSuggestedSection() {
  hideAll(); pushNavState("suggested");
  document.getElementById("suggested-section").style.display = "flex";
  COMBO_DATA.suggDealer = Array.from(new Set((APP.suggested || []).map(r => r.dealer).filter(Boolean))).sort();
  resetSuggestedInputs();
}
function filterSuggByDealer() {
  const dealer = document.getElementById("suggDealerInput").value.trim();
  const tbody = document.getElementById("suggTableBody");
  const copyBtn = document.getElementById("copyOrderBtn");
  const waBtn = document.getElementById("waOrderBtn");
  const valBox = document.getElementById("suggTotalValBox");
  const banner = document.getElementById("suggRiskBanner");
  if (!dealer) { resetSuggestedInputs(); return; }
  currentSuggList = APP.suggested.filter(r => r.dealer === dealer);

  const dInfo = getDealerByName(dealer);
  if (dInfo && (dInfo.outstanding > 0 || dInfo.net < 0)) {
    banner.style.display = "block";
    banner.className = "risk-banner " + (dInfo.net < 0 ? "danger" : "safe");
    banner.innerText = `${dInfo.net < 0 ? "RISK" : "SAFE"}: Stock ${fmtShortINR(dInfo.stockValue)} | OS ${fmtShortINR(dInfo.outstanding)} | Net ${dInfo.net > 0 ? "+" : ""}${fmtShortINR(dInfo.net)}`;
  } else { banner.style.display = "none"; }

  if (!currentSuggList.length) {
    copyBtn.style.display = "none"; waBtn.style.display = "none"; valBox.style.display = "none";
    tbody.innerHTML = emptyHTML("No Order Suggestions"); return;
  }
  let totalAmt = 0;
  tbody.innerHTML = currentSuggList.map(r => {
    totalAmt += r.amt;
    const color = r.isDistAvailable ? "color:#dc2626; font-weight:800;" : "font-weight:600;";
    return `<tr>
      <td><div style="${color}">${r.model}</div><div class="sub-text">${r.price ? fmtINR(r.price) : "No Price"}</div></td>
      <td style="text-align:center; color:var(--text-sec);">${r.currStock}</td>
      <td style="text-align:center; font-weight:800; color:var(--primary); font-size:14px;">${r.qty}</td>
      <td style="text-align:right; font-weight:700;">${r.amt ? fmtShortINR(r.amt) : "-"}</td>
    </tr>`;
  }).join("");
  valBox.innerText = "Total: " + fmtINR(totalAmt);
  valBox.style.display = "block"; copyBtn.style.display = "flex"; waBtn.style.display = "flex";
}
function copySuggestedOrder() {
  if (!currentSuggList.length) return;
  const text = getFormattedOrderText();
  navigator.clipboard.writeText(text).then(() => showToast("Order Copied!"))
    .catch(() => openPopup("Copy Text", text.replace(/\n/g, "<br>")));
}
function shareOrderWhatsApp() {
  if (!currentSuggList.length) return;
  window.open("https://wa.me/?text=" + encodeURIComponent(getFormattedOrderText()), "_blank");
}
function resetSuggestedInputs() {
  const el = document.getElementById("suggDealerInput");
  if (el) el.value = "";
  document.getElementById("copyOrderBtn").style.display = "none";
  document.getElementById("waOrderBtn").style.display = "none";
  document.getElementById("suggTotalValBox").style.display = "none";
  document.getElementById("suggRiskBanner").style.display = "none";
  currentSuggList = [];
  document.getElementById("suggTableBody").innerHTML = startHTML("Search or Select a Dealer");
}

// --- 2. ACTIVATION REPORT (COMPACT + YESTERDAY DIRECT) ---
function openReportSection() {
  hideAll(); pushNavState("activation");
  document.getElementById("report-section").style.display = "flex";
  renderHeaders("actTable", APP.raw.activation.headers);
  resetActInputs();
}
function openYesterdayActivation() {
  checkAndGo("Activation Report", () => {
    openReportSection();
    setActQuickRange("yesterday");
  });
}
function toggleActDatePanel(forceState) {
  const panel = document.getElementById("actDatePanel");
  if (!panel) return;
  const shouldOpen = (typeof forceState === "boolean")
    ? forceState
    : (panel.style.display !== "block");
  panel.style.display = shouldOpen ? "block" : "none";
}
function clearQuickPills() {
  ["qYesterday", "q7Days", "qMonth"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove("active");
  });
}
function setActQuickRange(type) {
  clearQuickPills();
  const now = new Date();
  let start = new Date(now), end = new Date(now);
  if (type === "yesterday") {
    start.setDate(now.getDate() - 1);
    end.setDate(now.getDate() - 1);
    document.getElementById("qYesterday").classList.add("active");
  } else if (type === "7days") {
    start.setDate(now.getDate() - 6);
    document.getElementById("q7Days").classList.add("active");
  } else if (type === "month") {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
    document.getElementById("qMonth").classList.add("active");
  }
  document.getElementById("startDate").value = toYMD(start);
  document.getElementById("endDate").value = toYMD(end);
  applyActFilters();
  toggleActDatePanel(false);
}
function applyActFilters() {
  const sVal = document.getElementById("startDate").value;
  const eVal = document.getElementById("endDate").value;
  const q = document.getElementById("actSearch").value.toLowerCase();
  let temp = APP.raw.activation.rows;
  if (sVal && eVal) {
    if (sVal > eVal) { openPopup("Error", "Start Date moti chhe End Date karta."); return; }
    const start = new Date(sVal).setHours(0, 0, 0, 0);
    const end = new Date(eVal).setHours(23, 59, 59, 999);
    temp = temp.filter(r => r[4] >= start && r[4] <= end);
  }
  if (q) {
    temp = temp.filter(r =>
      String(r[0]).toLowerCase().includes(q) ||
      String(r[2]).toLowerCase().includes(q) ||
      String(r[3]).toLowerCase().includes(q)
    );
  }
  filteredActData = temp; actPage = 1;

  let totalVal = 0;
  const priceMap = (APP.analytics && APP.analytics.modelPriceMap) ? APP.analytics.modelPriceMap : {};
  filteredActData.forEach(r => { totalVal += (priceMap[normKey(r[3])] || 0); });

  document.getElementById("actTotalCount").innerText = filteredActData.length;
  const valEl = document.getElementById("actTotalValue");
  if (valEl) valEl.innerText = fmtINR(totalVal);
  renderActTable();
}
function renderActTable() {
  const tbody = document.getElementById("actTableBody");
  if (!filteredActData.length) { tbody.innerHTML = emptyHTML("No Data Found"); updateActPagination(); return; }
  const start = (actPage - 1) * actPerPage;
  tbody.innerHTML = filteredActData.slice(start, start + actPerPage)
    .map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join("");
  updateActPagination();
}
function changeActPage(dir) { actPage += dir; renderActTable(); document.querySelector("#report-section .table-wrapper").scrollTop = 0; }
function updateActPagination() {
  const total = Math.ceil(filteredActData.length / actPerPage) || 1;
  document.getElementById("actPageInfo").innerText = `Page ${actPage} / ${total}`;
  document.getElementById("actPrevBtn").disabled = actPage === 1;
  document.getElementById("actNextBtn").disabled = actPage === total;
}
function resetActInputs() {
  clearQuickPills();
  toggleActDatePanel(false);
  document.getElementById("startDate").value = "";
  document.getElementById("endDate").value = "";
  const s = document.getElementById("actSearch"); s.value = ""; toggleClearX(s);
  document.getElementById("actTotalCount").innerText = "0";
  const valEl = document.getElementById("actTotalValue");
  if (valEl) valEl.innerText = "₹0";
  filteredActData = []; actPage = 1;
  document.getElementById("actTableBody").innerHTML = startHTML("Tap 'Date ▾' & Select Range");
  updateActPagination();
}

// --- 3. DEALER WISE STOCK (MATRIX + MODEL SEARCH + HEADER TOGGLE) ---
let currentDealerMatrix = [];
let dealerMtdOnly = false;
let dealer40Only = false;

function openDealerSection() {
  hideAll(); pushNavState("dealer");
  document.getElementById("dealer-section").style.display = "flex";
  const rows = (APP.raw && APP.raw.stock && APP.raw.stock.rows) ? APP.raw.stock.rows : [];
  const names = new Set();
  rows.forEach(s => { if (s[1]) names.add(s[1]); });
  if (APP.raw && APP.raw.activation && APP.raw.activation.rows) {
    APP.raw.activation.rows.forEach(r => { if (r[2]) names.add(String(r[2]).trim()); });
  }
  COMBO_DATA.dealer = Array.from(names).filter(Boolean).sort();
  resetDealerInputs();
}

function toggleDealerActFilter(type) {
  if (type === "mtd") {
    dealerMtdOnly = !dealerMtdOnly;
    if (dealerMtdOnly) dealer40Only = false;
  } else if (type === "40d") {
    dealer40Only = !dealer40Only;
    if (dealer40Only) dealerMtdOnly = false;
  }
  updateDealerHeaderPills();
  renderDealerMatrixRows();
}

function updateDealerHeaderPills() {
  const thMtd = document.getElementById("thMtdAct");
  const th40 = document.getElementById("th40Act");
  if (thMtd) {
    thMtd.classList.toggle("active-filter", dealerMtdOnly);
    thMtd.innerText = dealerMtdOnly ? "MTD Act ✓" : "MTD Act";
  }
  if (th40) {
    th40.classList.toggle("active-filter", dealer40Only);
    th40.innerText = dealer40Only ? "40D Act ✓" : "40D Act";
  }
}

function filterDealerTable() {
  const d = document.getElementById("dealerInput").value.trim();
  const strip = document.getElementById("dealerStatsStrip");
  const codeStrip = document.getElementById("dealerCodeStrip");
  const searchWrap = document.getElementById("dealerModelSearchWrap");
  if (!d) { resetDealerInputs(); return; }

  const dNorm = normKey(d);
  const info = getDealerByName(d);
  const dCode = info ? info.code : "";
  const dCodeNorm = normKey(dCode);

  codeStrip.style.display = "flex";
  document.getElementById("dStripName").innerText = d;
  document.getElementById("dStripCode").innerText = dCode || "-";
  if (searchWrap) searchWrap.style.display = "flex";

  if (info) {
    strip.style.display = "grid";
    document.getElementById("dStockVal").innerText = fmtShortINR(info.stockValue);
    document.getElementById("dOutVal").innerText = fmtShortINR(info.outstanding);
    document.getElementById("dNetVal").innerText = (info.net > 0 ? "+" : "") + fmtShortINR(info.net);
    document.getElementById("dNetBox").className = "stat-box " + (info.net < 0 ? "danger" : "safe");
  } else {
    strip.style.display = "none";
  }

  const matrix = {};
  const addModel = (mName) => {
    const k = normKey(mName);
    if (!k) return null;
    if (!matrix[k]) {
      const price = APP.analytics.modelPriceMap[k] || 0;
      matrix[k] = { model: String(mName).trim(), price, stock: 0, mtdAct: 0, act40: 0 };
    }
    return matrix[k];
  };

  const stockRows = (APP.raw && APP.raw.stock && APP.raw.stock.rows) ? APP.raw.stock.rows : [];
  stockRows.forEach(s => {
    const sNameNorm = normKey(s[1]);
    const sCodeNorm = normKey(s[0]);
    if (sNameNorm === dNorm || (dCodeNorm && sCodeNorm === dCodeNorm)) {
      const qty = Number(s[2]) || 0;
      const model = s[3];
      if (!model) return;
      const mObj = addModel(model);
      if (mObj) {
        mObj.stock += qty;
        if (!mObj.price && Number(s[4]) > 0) mObj.price = Number(s[4]);
      }
    }
  });

  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();
  const limit40 = Date.now() - (40 * 86400000);

  const actRows = (APP.raw && APP.raw.activation && APP.raw.activation.rows) ? APP.raw.activation.rows : [];
  actRows.forEach(r => {
    const aNameNorm = normKey(r[2]);
    const aCodeNorm = normKey(r[5]);
    if (aNameNorm === dNorm || (dCodeNorm && aCodeNorm === dCodeNorm)) {
      const ts = r[4];
      if (!ts) return;
      const dt = new Date(ts);
      const isMTD = (dt.getFullYear() === curYear && dt.getMonth() === curMonth);
      const is40 = (ts >= limit40);
      if (!isMTD && !is40) return;
      const model = r[3];
      if (!model) return;
      const mObj = addModel(model);
      if (mObj) {
        if (isMTD) mObj.mtdAct += 1;
        if (is40) mObj.act40 += 1;
      }
    }
  });

  currentDealerMatrix = Object.values(matrix)
    .filter(m => m.stock !== 0 || m.mtdAct > 0 || m.act40 > 0)
    .sort((a, b) => a.model.localeCompare(b.model));

  dealerMtdOnly = false;
  dealer40Only = false;
  updateDealerHeaderPills();
  const ms = document.getElementById("dealerModelSearch");
  if (ms) { ms.value = ""; toggleClearX(ms); }

  renderDealerMatrixRows();
}

function renderDealerMatrixRows() {
  const tbody = document.getElementById("dealerTableBody");
  const q = (document.getElementById("dealerModelSearch") ? document.getElementById("dealerModelSearch").value : "").trim().toLowerCase();

  let list = currentDealerMatrix.slice();
  if (q) list = list.filter(m => m.model.toLowerCase().includes(q));
  if (dealerMtdOnly) list = list.filter(m => m.mtdAct > 0);
  if (dealer40Only) list = list.filter(m => m.act40 > 0);

  if (!list.length) {
    tbody.innerHTML = emptyHTML("No Matching Models");
    return;
  }

  let totStk = 0, totMtd = 0, tot40 = 0;
  let rowsHtml = list.map(m => {
    totStk += m.stock;
    totMtd += m.mtdAct;
    tot40 += m.act40;
    const isDead = (m.stock > 0 && m.act40 === 0);
    const isHot = (m.stock === 0 && m.act40 > 0);
    const stkColor = isDead ? "color:#dc2626;" : (isHot ? "color:#ea580c;" : "color:var(--text-main);");
    return `<tr>
      <td>
        <div style="font-weight:700;">${m.model}</div>
        <div class="sub-text">${m.price ? fmtINR(m.price) : "No Price"}${isDead ? " • <span style='color:#dc2626;'>SLOW</span>" : ""}</div>
      </td>
      <td style="text-align:center; font-weight:800; ${stkColor}">${m.stock}</td>
      <td style="text-align:center; font-weight:700; color:var(--primary);">${m.mtdAct}</td>
      <td style="text-align:center; font-weight:700; color:#16a34a;">${m.act40}</td>
    </tr>`;
  }).join("");

  rowsHtml += `<tr style="background:var(--surface-alt); font-weight:800;">
    <td style="color:var(--text-main);">TOTAL (${list.length} Models)</td>
    <td style="text-align:center; color:var(--text-main);">${totStk}</td>
    <td style="text-align:center; color:var(--primary);">${totMtd}</td>
    <td style="text-align:center; color:#16a34a;">${tot40}</td>
  </tr>`;

  tbody.innerHTML = rowsHtml;
}

function resetDealerInputs() {
  const el = document.getElementById("dealerInput");
  if (el) el.value = "";
  const ms = document.getElementById("dealerModelSearch");
  if (ms) { ms.value = ""; toggleClearX(ms); }
  const searchWrap = document.getElementById("dealerModelSearchWrap");
  if (searchWrap) searchWrap.style.display = "none";
  document.getElementById("dealerStatsStrip").style.display = "none";
  document.getElementById("dealerCodeStrip").style.display = "none";
  currentDealerMatrix = [];
  dealerMtdOnly = false;
  dealer40Only = false;
  updateDealerHeaderPills();
  document.getElementById("dealerTableBody").innerHTML = startHTML("Search or Select a Dealer");
}
// --- 4. MODEL WISE STOCK (SEARCHABLE COMBO) ---
function openModelSection() {
  hideAll(); pushNavState("model");
  document.getElementById("model-section").style.display = "flex";
  const rows = (APP.raw && APP.raw.stock && APP.raw.stock.rows) ? APP.raw.stock.rows : [];
  COMBO_DATA.model = Array.from(new Set(rows.map(s => s[3]).filter(Boolean))).sort();
  resetModelInputs();
}
function filterModelTable() {
  const m = document.getElementById("modelInput").value.trim();
  const tbody = document.getElementById("modelTableBody");
  const strip = document.getElementById("modelPriceStrip");
  if (!m) { resetModelInputs(); return; }
  const rows = APP.raw.stock.rows.filter(s => s[3] === m && Number(s[2]) !== 0);
  if (!rows.length) { strip.style.display = "none"; tbody.innerHTML = emptyHTML("No Stock"); return; }
  const price = APP.analytics.modelPriceMap[normKey(m)] || Number(rows[0][4]) || 0;
  let totalQty = 0; rows.forEach(r => totalQty += Number(r[2]) || 0);
  strip.style.display = "flex";
  document.getElementById("modelPriceLabel").innerText = "Model Price: " + fmtINR(price);
  document.getElementById("modelTotalQtyVal").innerText = `${totalQty} pcs`;
  tbody.innerHTML = rows.map(r => {
    const qty = Number(r[2]) || 0, val = qty * price;
    return `<tr><td style="font-weight:600;">${r[1]}</td><td style="text-align:center; font-weight:700;">${qty}</td><td style="text-align:right; font-weight:700; color:var(--primary);">${val ? fmtShortINR(val) : "-"}</td></tr>`;
  }).join("");
}
function resetModelInputs() {
  const el = document.getElementById("modelInput");
  if (el) el.value = "";
  document.getElementById("modelPriceStrip").style.display = "none";
  document.getElementById("modelTableBody").innerHTML = startHTML("Search or Select Model");
}

// --- 5. OUTSTANDING & RISK (3 TABS + DEALER_OS 25+ DAYS HIGH RISK) ---
function openOutstandingSection() {
  hideAll(); pushNavState("outstanding");
  document.getElementById("outstanding-section").style.display = "flex";
  outFilterMode = "risk"; dosSubFilter = "all"; updateOutPills(); resetOutInputs();
}
function setOutFilter(mode) { outFilterMode = mode; updateOutPills(); renderOutstandingTable(); }
function setDosSubFilter(mode) { dosSubFilter = mode; renderOutstandingTable(); }
function updateOutPills() {
  document.getElementById("pillRisk").className = "pill-btn" + (outFilterMode === "risk" ? " risk-active" : "");
  document.getElementById("pillAll").className = "pill-btn" + (outFilterMode === "all" ? " active" : "");
  const dosBtn = document.getElementById("pillDos");
  if (dosBtn) dosBtn.className = "pill-btn" + (outFilterMode === "dos" ? " active" : "");
}
function toggleDosCard(idx) {
  const el = document.getElementById("dosBills_" + idx);
  if (el) el.style.display = (el.style.display === "block") ? "none" : "block";
}
function renderOutstandingTable() {
  const q = (document.getElementById("outSearch").value || "").toLowerCase();
  const tableWrap = document.querySelector("#outstanding-section .table-wrapper");
  const dosBox = document.getElementById("dosListContainer");

  if (outFilterMode === "dos") {
    if (tableWrap) tableWrap.style.display = "none";
    if (dosBox) dosBox.style.display = "block";

    const dos = (APP.raw && APP.raw.dealerOs) ? APP.raw.dealerOs : { asOnDate: "", parties: [] };
    let allParties = dos.parties || [];
    if (q) allParties = allParties.filter(p => p.name.toLowerCase().includes(q));

    let grandTotalOS = 0;
    let total25UpOS = 0;
    const enrichedParties = allParties.map(p => {
      const enrichedParties = allParties.map(p => {
      const bills = p.bills || [];
      let p25Bal = 0;
      let has25Up = false;
      bills.forEach(b => {
        if ((Number(b.dueDays) || 0) >= 25) {
          has25Up = true;
          p25Bal = Number(b.balAmt) || 0; // સીધું Running Balance જ લઈ લેશે (સરવાળો નહીં)
        }
      });
      grandTotalOS += Number(p.totalBal) || 0;
      total25UpOS += p25Bal;
      return Object.assign({}, p, { p25Bal, has25Up });
    });
      grandTotalOS += Number(p.totalBal) || 0;
      total25UpOS += p25Bal;
      return Object.assign({}, p, { p25Bal, has25Up });
    });

    const filteredParties = (dosSubFilter === "25up")
      ? enrichedParties.filter(p => p.has25Up)
      : enrichedParties;

    window._currentDosParties = filteredParties;
    window._currentDosDate = dos.asOnDate || "";

    document.getElementById("outCountLabel").innerText = `${filteredParties.length} Parties`;

    let html = dos.asOnDate ? `<div style="font-size:11.5px; font-weight:700; color:var(--primary); text-align:center; margin-bottom:8px;">${dos.asOnDate}</div>` : "";
    html += `<div class="dos-summary-grid">
      <div class="dos-sum-box">
        <div class="dos-sum-lbl">Total OS</div>
        <div class="dos-sum-val">${fmtINR(grandTotalOS)}</div>
      </div>
      <div class="dos-sum-box risk">
        <div class="dos-sum-lbl">25+ Days OS</div>
        <div class="dos-sum-val">${fmtINR(total25UpOS)}</div>
      </div>
    </div>`;
    html += `<div class="dos-sub-pills">
      <button class="pill-btn ${dosSubFilter === 'all' ? 'active' : ''}" onclick="setDosSubFilter('all')">All OS (${enrichedParties.length})</button>
      <button class="pill-btn ${dosSubFilter === '25up' ? 'risk-active' : ''}" onclick="setDosSubFilter('25up')">25+ Days High Risk (${enrichedParties.filter(p => p.has25Up).length})</button>
    </div>`;

    if (!filteredParties.length) {
      html += `<div class="empty-state"><div class="empty-text">No Outstanding Data Found</div></div>`;
      dosBox.innerHTML = html;
      return;
    }

    html += filteredParties.map((p, idx) => {
      const billsHtml = (p.bills || []).map(b => {
        const isHigh = (Number(b.dueDays) || 0) > 25;
        const dueCls = isHigh ? "dos-due-red" : "";
        return `<div class="dos-bill-row">
          <div>
            <div style="font-weight:700;">${b.billNo} <span style="color:var(--text-sec); font-weight:500;">• ${b.billDate}</span></div>
            <div class="sub-text ${dueCls}">${b.dueDays} Days ${isHigh ? '• HIGH RISK' : ''}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-weight:700;">${fmtINR(b.billAmt)}</div>
            <div class="sub-text">Bal: ${fmtINR(b.balAmt)}</div>
          </div>
        </div>`;
      }).join("");

      return `<div class="dos-card ${p.has25Up ? 'high-risk' : ''}">
        <div class="dos-head" onclick="toggleDosCard(${idx})">
          <div>
            <div class="dos-name">${p.name}${p.has25Up ? '<span class="dos-badge">25+ Days</span>' : ''}</div>
            <div class="dos-sub">${p.bills.length} Bill(s) • Max ${p.maxDue} Days ▾</div>
            ${p.p25Bal > 0 ? `<div style="font-size:11px; color:#dc2626; font-weight:700; margin-top:2px;">25+ Days OS: ${fmtINR(p.p25Bal)}</div>` : ''}
          </div>
          <div class="dos-amt">${fmtINR(p.totalBal)}</div>
        </div>
        <div class="dos-bills" id="dosBills_${idx}">
          <div class="dos-share-bar">
            <button class="dos-wa-btn" onclick="event.stopPropagation(); shareDosAsImage(${idx});">
              <span class="material-icons" style="font-size:15px;">share</span> Share Image
            </button>
          </div>
          ${billsHtml}
        </div>
      </div>`;
    }).join("");

    dosBox.innerHTML = html;
    return;
  }

  if (tableWrap) tableWrap.style.display = "block";
  if (dosBox) dosBox.style.display = "none";

  let list = APP.analytics.riskList || [];
  if (outFilterMode === "risk") list = list.filter(d => d.net < 0);
  if (q) list = list.filter(d => d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q));
  document.getElementById("outCountLabel").innerText = `${list.length} Dealers`;
  const tbody = document.getElementById("outTableBody");
  if (!list.length) { tbody.innerHTML = emptyHTML(outFilterMode === "risk" ? "No Risk Dealers!" : "No Data Found"); return; }
  tbody.innerHTML = list.map(d => {
    const netColor = d.net < 0 ? "color:#dc2626;" : "color:#16a34a;";
    return `<tr>
      <td><div style="font-weight:700;">${d.name}</div><div class="sub-text">${d.code}</div></td>
      <td style="text-align:right;"><div style="font-weight:600;">${fmtShortINR(d.stockValue)}</div><div class="sub-text">OS: ${fmtShortINR(d.outstanding)}</div></td>
      <td style="text-align:right; font-weight:800; ${netColor}">${(d.net > 0 ? "+" : "") + fmtShortINR(d.net)}</td>
    </tr>`;
  }).join("");
}

async function shareDosAsImage(idx) {
  const parties = window._currentDosParties || [];
  const p = parties[idx];
  if (!p) return;

  if (typeof html2canvas === "undefined") {
    openPopup("Error", "Image generator load nathi thayu. Internet check karo.");
    return;
  }

  showSync("Creating Image...", p.name);

  const wrap = document.createElement("div");
  wrap.style.cssText = "position:fixed; left:-9999px; top:0; width:420px; background:#ffffff; color:#0f172a; font-family:Inter,Arial,sans-serif; padding:18px; border:1px solid #cbd5e1; border-radius:12px;";

  const rowsHtml = (p.bills || []).map(b => `
    <tr style="border-bottom:1px solid #e2e8f0;">
      <td style="padding:7px 4px; font-weight:700; font-size:11px;">${b.billNo}</td>
      <td style="padding:7px 4px; font-size:11px; color:#475569;">${b.billDate}</td>
      <td style="padding:7px 4px; font-size:11px; text-align:center; font-weight:800; color:${b.dueDays > 25 ? '#dc2626' : '#0f172a'};">${b.dueDays}</td>
      <td style="padding:7px 4px; font-size:11px; text-align:right;">${fmtINR(b.billAmt)}</td>
      <td style="padding:7px 4px; font-size:11px; text-align:right; font-weight:700;">${fmtINR(b.balAmt)}</td>
    </tr>
  `).join("");

  wrap.innerHTML = `
    <div style="background:linear-gradient(135deg,#2563eb,#1d4ed8); color:#fff; padding:12px 14px; border-radius:10px; margin-bottom:12px;">
      <div style="font-size:11px; opacity:0.9; font-weight:600; text-transform:uppercase;">Outstanding Statement</div>
      <div style="font-size:16px; font-weight:800; margin-top:2px;">${p.name}</div>
      ${window._currentDosDate ? `<div style="font-size:11px; margin-top:4px; opacity:0.95;">${window._currentDosDate}</div>` : ""}
    </div>
    <table style="width:100%; border-collapse:collapse; margin-bottom:12px;">
      <thead>
        <tr style="background:#f1f5f9; border-bottom:2px solid #cbd5e1;">
          <th style="padding:7px 4px; font-size:10px; text-align:left; color:#334155;">Bill No</th>
          <th style="padding:7px 4px; font-size:10px; text-align:left; color:#334155;">Date</th>
          <th style="padding:7px 4px; font-size:10px; text-align:center; color:#334155;">Days</th>
          <th style="padding:7px 4px; font-size:10px; text-align:right; color:#334155;">Bill Amt</th>
          <th style="padding:7px 4px; font-size:10px; text-align:right; color:#334155;">Balance</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    ${p.p25Bal > 0 ? `
    <div style="display:flex; justify-content:space-between; align-items:center; background:#fff7ed; border:1px solid #fed7aa; padding:8px 12px; border-radius:8px; margin-bottom:8px;">
      <div style="font-size:11.5px; font-weight:700; color:#c2410c;">25+ Days Overdue (High Risk)</div>
      <div style="font-size:14px; font-weight:800; color:#ea580c;">${fmtINR(p.p25Bal)}</div>
    </div>` : ""}
    <div style="display:flex; justify-content:space-between; align-items:center; background:#fef2f2; border:1px solid #fecaca; padding:10px 12px; border-radius:8px;">
      <div style="font-size:12px; font-weight:700; color:#991b1b;">Total Outstanding (${p.bills.length} Bills)</div>
      <div style="font-size:17px; font-weight:800; color:#dc2626;">${fmtINR(p.totalBal)}</div>
    </div>
    <div style="font-size:9.5px; color:#64748b; text-align:center; margin-top:10px;">Generated via TSE Support App</div>
  `;

  document.body.appendChild(wrap);

  try {
    const canvas = await html2canvas(wrap, { scale: 2, backgroundColor: "#ffffff" });
    document.body.removeChild(wrap);
    hideSync();

    const safeName = p.name.replace(/[^a-zA-Z0-9]/g, "_").substring(0, 25);
    const fileName = `OS_${safeName}.png`;

    canvas.toBlob(async blob => {
      const file = new File([blob], fileName, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: `${p.name} - Outstanding`,
            text: `*${p.name}*\nTotal OS: ${fmtINR(p.totalBal)}${p.p25Bal > 0 ? `\n25+ Days OS: ${fmtINR(p.p25Bal)}` : ""}\n${window._currentDosDate}`
          });
          return;
        } catch (err) {}
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      a.click();
      showToast("Image Downloaded! Share on WhatsApp.");
    }, "image/png");
  } catch (e) {
    if (wrap.parentNode) document.body.removeChild(wrap);
    hideSync();
    openPopup("Error", "Image banavva ma problem aavyo.");
  }
}
function resetOutInputs() { const el = document.getElementById("outSearch"); el.value = ""; toggleClearX(el); renderOutstandingTable(); }

// --- 6. UPGRADE MODELS (FIXED SEARCH & CASCADING FILTER) ---
function openUpgradeSection() {
  hideAll();
  pushNavState("upgrade");
  document.getElementById("upgrade-section").style.display = "flex";

  const h = (APP.raw && APP.raw.upgrade && APP.raw.upgrade.headers) ? APP.raw.upgrade.headers : ["Col A", "Col B", "Col C", "Col D"];
  const mapIdx = [3, 0, 1, 2];
  const ids = ["upSearchD", "upSearchA", "upSearchB", "upSearchC"];
  const lists = ["listD", "listA", "listB", "listC"];

  document.getElementById("upHeaderTitles").innerHTML =
    mapIdx.map(i => `<th>${h[i] || "Col"}</th>`).join("");

  document.getElementById("upHeaderInputs").innerHTML =
    mapIdx.map((i, idx) =>
      `<th>
         <input list="${lists[idx]}" id="${ids[idx]}" placeholder="Search ${h[i] || ''}..."
                oninput="debouncedUpFilter()" onchange="applyUpgradeFilters()" autocomplete="off">
       </th>`
    ).join("");

  resetUpgradeInputs();
}
function debouncedUpFilter() { clearTimeout(debounceTimer); debounceTimer = setTimeout(applyUpgradeFilters, 180); }
function applyUpgradeFilters() {
  const allRows = (APP.raw && APP.raw.upgrade && APP.raw.upgrade.rows) ? APP.raw.upgrade.rows : [];
  const vA = String(document.getElementById("upSearchA").value || "").trim().toLowerCase();
  const vB = String(document.getElementById("upSearchB").value || "").trim().toLowerCase();
  const vC = String(document.getElementById("upSearchC").value || "").trim().toLowerCase();
  const vD = String(document.getElementById("upSearchD").value || "").trim().toLowerCase();

  filteredUpData = allRows.filter(r => {
    const cA = String(r[0] || "").toLowerCase();
    const cB = String(r[1] || "").toLowerCase();
    const cC = String(r[2] || "").toLowerCase();
    const cD = String(r[3] || "").toLowerCase();
    return (!vA || cA.includes(vA)) && (!vB || cB.includes(vB)) && (!vC || cC.includes(vC)) && (!vD || cD.includes(vD));
  });

  upPage = 1;
  populateUpgradeLists(filteredUpData);
  renderUpgradeTable();
}
function populateUpgradeLists(rows) {
  const sets = [new Set(), new Set(), new Set(), new Set()];
  rows.forEach(r => {
    for (let i = 0; i < 4; i++) {
      const val = String(r[i] || "").trim();
      if (val) sets[i].add(val);
    }
  });
  ["listA", "listB", "listC", "listD"].forEach((id, i) => {
    const dl = document.getElementById(id);
    if (!dl) return;
    dl.innerHTML = "";
    Array.from(sets[i]).sort().slice(0, 500).forEach(v => {
      const opt = document.createElement("option");
      opt.value = v;
      dl.appendChild(opt);
    });
  });
}
function renderUpgradeTable() {
  const tbody = document.getElementById("upgradeTableBody");
  if (!filteredUpData.length) {
    tbody.innerHTML = emptyHTML("No Matches Found");
    document.getElementById("pageInfo").innerText = "0 / 0";
    document.getElementById("prevBtn").disabled = true;
    document.getElementById("nextBtn").disabled = true;
    return;
  }
  const start = (upPage - 1) * upPerPage;
  tbody.innerHTML = filteredUpData.slice(start, start + upPerPage).map(r =>
    `<tr><td>${r[3] || "-"}</td><td>${r[0] || "-"}</td><td>${r[1] || "-"}</td><td>${r[2] || "-"}</td></tr>`
  ).join("");
  const total = Math.ceil(filteredUpData.length / upPerPage) || 1;
  document.getElementById("pageInfo").innerText = `Page ${upPage} / ${total} (${filteredUpData.length})`;
  document.getElementById("prevBtn").disabled = upPage === 1;
  document.getElementById("nextBtn").disabled = upPage === total;
}
function changeUpgradePage(dir) { upPage += dir; renderUpgradeTable(); document.querySelector("#upgrade-section .table-wrapper").scrollTop = 0; }
function resetUpgradeInputs() {
  ["upSearchA", "upSearchB", "upSearchC", "upSearchD"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
  filteredUpData = (APP.raw && APP.raw.upgrade && APP.raw.upgrade.rows) ? APP.raw.upgrade.rows : [];
  upPage = 1; populateUpgradeLists(filteredUpData); renderUpgradeTable();
}

// --- 7. TARGET & NPO ---
function openTargetMenu() {
  hideAll(); pushNavState("target-menu");
  document.getElementById("target-menu-section").style.display = "flex";
  const container = document.getElementById("target-btn-container"); container.innerHTML = "";
  const btns = APP.raw.target.buttons || ["Report 1", "Report 2", "Report 3", "Report 4"];
  btns.forEach((name, idx) => {
    if (APP.config && APP.config[name] && String(APP.config[name].status).trim().toLowerCase() === "hide") return;
    const btn = document.createElement("button"); btn.className = "menu-card";
    const icon = idx === 0 ? "pie_chart" : (idx === 1 ? "campaign" : "show_chart");
    btn.innerHTML = `<span class="material-icons">${icon}</span><span class="label">${name || "Report " + (idx + 1)}</span>`;
    const action = idx === 0 ? () => openTargetDetail(name) : (idx === 1 ? openNpoSection : () => openPopup(name, "Feature Coming Soon"));
    btn.onclick = () => checkAndGo(name, action);
    container.appendChild(btn);
  });
}
function openTargetDetail(title) {
  hideAll(); pushNavState("target-detail");
  document.getElementById("target-detail-section").style.display = "flex";
  document.getElementById("tgt-header-title").innerText = title || "Detail Report";
  const th = document.querySelector("#targetTable thead th:first-child");
  if (th) th.innerText = APP.raw.target.mainHeader || "Parameter";
  document.getElementById("tgtList").innerHTML = APP.raw.target.data.map(r => `<option value="${r.key}">`).join("");
  resetTargetSearch();
}
function filterTargetTable() {
  const val = document.getElementById("tgtInput").value;
  const tbody = document.getElementById("targetTableBody");
  if (!val) { tbody.innerHTML = startHTML("Select Name"); return; }
  const rec = APP.raw.target.data.find(r => r.key === val);
  if (!rec) { tbody.innerHTML = emptyHTML("Not Found"); return; }
  tbody.innerHTML = APP.raw.target.labels.map(l => `<tr><td style="background:var(--surface-alt); font-weight:600; color:var(--text-sec);">${l.label}</td><td style="font-weight:700; color:var(--primary);">${rec.cols[l.colIdx]}</td></tr>`).join("");
}
function resetTargetSearch() { const el = document.getElementById("tgtInput"); el.value = ""; toggleClearX(el); document.getElementById("targetTableBody").innerHTML = startHTML("Select Name from List"); }
function openNpoSection() {
  hideAll(); pushNavState("npo");
  document.getElementById("npo-section").style.display = "flex";
  document.getElementById("npoList").innerHTML = APP.raw.npo.data.map(r => `<option value="${r.key}">`).join("");
  resetNpoSearch();
}
function filterNpoTable() {
  const val = document.getElementById("npoInput").value;
  const tbody = document.getElementById("npoTableBody");
  if (!val) { tbody.innerHTML = startHTML("Select NPO"); return; }
  const rec = APP.raw.npo.data.find(r => r.key === val);
  if (!rec) { tbody.innerHTML = emptyHTML("Not Found"); return; }
  tbody.innerHTML = APP.raw.npo.headers.map((h, i) => h ? `<tr><td style="background:var(--surface-alt); font-weight:600; color:var(--text-sec);">${h}</td><td style="font-weight:700; color:var(--primary);">${rec.row[i] || "-"}</td></tr>` : "").join("");
}
function resetNpoSearch() { const el = document.getElementById("npoInput"); el.value = ""; toggleClearX(el); document.getElementById("npoTableBody").innerHTML = startHTML("Select NPO from List"); }

// --- 8. ADMIN PANEL: MANAGE USERS ---
async function openManageUsers() {
  hideAll(); pushNavState("admin-users");
  document.getElementById("admin-users-section").style.display = "flex";
  const user = getSavedUser();
  if (!user) return;
  showSync("Loading Users...", "Fetching user list");
  try {
    const res = await callAPI({ action: "getUsers", userId: user.userId, pin: user.pin, deviceId: getOrCreateDeviceId() });
    hideSync();
    if (res.status === "ok") {
      adminUsersCache = res.users || [];
      renderUsersList();
    } else {
      openPopup("Error", res.message || "Could not load users");
    }
  } catch (e) {
    hideSync(); openPopup("Error", "Server connection failed.");
  }
}
function renderUsersList() {
  const q = (document.getElementById("userSearchInput").value || "").toLowerCase();
  const box = document.getElementById("usersListContainer");
  const list = adminUsersCache.filter(u => u.name.toLowerCase().includes(q) || u.userId.toLowerCase().includes(q));
  if (!list.length) { box.innerHTML = `<div class="empty-state"><div class="empty-text">No users found</div></div>`; return; }

  box.innerHTML = list.map(u => {
    const isAdmin = String(u.role).toLowerCase() === "admin";
    const isActive = String(u.status).toLowerCase() === "active";
    const nextStatus = isActive ? "Block" : "Active";
    return `<div class="user-card">
      <div class="user-card-top">
        <div>
          <div class="user-name">${u.name}<span class="role-badge ${isAdmin ? 'admin' : ''}">${u.role}</span></div>
          <div class="user-meta">ID: ${u.userId} | PIN: ${u.pin} | Device: ${u.deviceId ? 'Locked' : 'Free'}</div>
        </div>
        <button class="mini-btn ${isActive ? 'green' : 'red'}" onclick="quickToggleStatus('${u.userId}','${nextStatus}')">${isActive ? 'Active' : 'Blocked'}</button>
      </div>
      <div class="user-card-actions">
        <button class="mini-btn blue" onclick="editUserById('${u.userId}')"><span class="material-icons" style="font-size:14px;">edit</span> Edit</button>
        <button class="mini-btn" onclick="quickResetDevice('${u.userId}')"><span class="material-icons" style="font-size:14px;">phonelink_erase</span> Reset Device</button>
      </div>
    </div>`;
  }).join("");
}
function editUserById(uid) {
  const u = adminUsersCache.find(x => x.userId === uid);
  if (u) openUserForm(u);
}
function openUserForm(u) {
  hideAll(); pushNavState("user-form");
  document.getElementById("user-form-section").style.display = "flex";
  document.getElementById("userFormTitle").innerText = u ? "Edit User" : "Add New User";
  document.getElementById("ufUserId").value = u ? u.userId : "";
  document.getElementById("ufUserId").disabled = !!u;
  document.getElementById("ufName").value = u ? u.name : "";
  document.getElementById("ufPin").value = u ? u.pin : "";
  document.getElementById("ufRole").value = u ? u.role : "TSE";
  document.getElementById("ufStatus").value = u ? u.status : "Active";
  const p = u ? (u.perms || {}) : {
    suggested: true, activation: true, dealer: true, model: false,
    risk: true, target: true, upgrade: true, finance: false, summary: true
  };
  ["suggested", "activation", "dealer", "model", "risk", "target", "upgrade", "finance", "summary"].forEach(k => {
    document.getElementById("p_" + k).checked = !!p[k];
  });
}
function applyPermPreset(type) {
  const presets = {
    admin: { suggested: 1, activation: 1, dealer: 1, model: 1, risk: 1, target: 1, upgrade: 1, finance: 1, summary: 1 },
    tse:   { suggested: 1, activation: 1, dealer: 1, model: 0, risk: 1, target: 1, upgrade: 1, finance: 0, summary: 1 },
    all:   { suggested: 1, activation: 1, dealer: 1, model: 1, risk: 1, target: 1, upgrade: 1, finance: 1, summary: 1 },
    none:  { suggested: 0, activation: 0, dealer: 0, model: 0, risk: 0, target: 0, upgrade: 0, finance: 0, summary: 0 }
  };
  const set = presets[type];
  Object.keys(set).forEach(k => { document.getElementById("p_" + k).checked = !!set[k]; });
}
async function submitUserForm() {
  const user = getSavedUser();
  const payloadUser = {
    userId: document.getElementById("ufUserId").value.trim(),
    name: document.getElementById("ufName").value.trim(),
    pin: document.getElementById("ufPin").value.trim(),
    role: document.getElementById("ufRole").value,
    status: document.getElementById("ufStatus").value,
    perms: {
      suggested: document.getElementById("p_suggested").checked,
      activation: document.getElementById("p_activation").checked,
      dealer: document.getElementById("p_dealer").checked,
      model: document.getElementById("p_model").checked,
      risk: document.getElementById("p_risk").checked,
      target: document.getElementById("p_target").checked,
      upgrade: document.getElementById("p_upgrade").checked,
      finance: document.getElementById("p_finance").checked,
      summary: document.getElementById("p_summary").checked
    }
  };
  if (!payloadUser.userId || !payloadUser.name || !payloadUser.pin) {
    openPopup("Required", "UserID, Name ane PIN banne jaruri chhe."); return;
  }
  showSync("Saving User...", "Updating Google Sheet");
  try {
    const res = await callAPI({
      action: "saveUser", userId: user.userId, pin: user.pin, deviceId: getOrCreateDeviceId(),
      user: JSON.stringify(payloadUser)
    });
    hideSync();
    if (res.status === "ok") {
      showToast(res.message);
      openManageUsers();
    } else {
      openPopup("Error", res.message || "Save failed");
    }
  } catch (e) {
    hideSync(); openPopup("Error", "Server connection failed.");
  }
}
async function quickToggleStatus(targetUserId, newStatus) {
  const user = getSavedUser();
  showSync("Updating Status...", targetUserId);
  try {
    const res = await callAPI({
      action: "toggleUserStatus", userId: user.userId, pin: user.pin, deviceId: getOrCreateDeviceId(),
      targetUserId, newStatus
    });
    hideSync();
    if (res.status === "ok") { showToast(res.message); openManageUsers(); }
    else openPopup("Error", res.message);
  } catch (e) { hideSync(); openPopup("Error", "Failed."); }
}
function quickResetDevice(targetUserId) {
  openConfirmPopup("Reset Device?", `Reset device lock for ${targetUserId}?`, async () => {
    const user = getSavedUser();
    showSync("Resetting Device...", targetUserId);
    try {
      const res = await callAPI({
        action: "resetDevice", userId: user.userId, pin: user.pin, deviceId: getOrCreateDeviceId(),
        targetUserId
      });
      hideSync();
      if (res.status === "ok") { showToast("Device Reset!"); openManageUsers(); }
      else openPopup("Error", res.message);
    } catch (e) { hideSync(); openPopup("Error", "Failed."); }
  });
}

// --- UI UTILS ---
function renderHeaders(id, headers) {
  document.querySelector(`#${id} thead tr`).innerHTML = headers.map(h => `<th>${h}</th>`).join("");
}
function startHTML(msg) {
  return `<tr><td colspan="100%"><div class="empty-state"><span class="material-icons empty-icon" style="color:var(--primary); opacity:1;">touch_app</span><div class="empty-text">${msg}</div></div></td></tr>`;
}
function emptyHTML(msg) {
  return `<tr><td colspan="100%"><div class="empty-state"><span class="material-icons empty-icon">search_off</span><div class="empty-text">${msg}</div></div></td></tr>`;
}
function showSync(title, sub) {
  document.getElementById("sync-status-title").innerText = title;
  document.getElementById("sync-status-sub").innerText = sub;
  document.getElementById("sync-overlay").style.display = "flex";
}
function hideSync() { document.getElementById("sync-overlay").style.display = "none"; }
function openPopup(t, m) {
  document.getElementById("popupTitle").innerText = t;
  document.getElementById("popupMessage").innerHTML = m;
  document.getElementById("modalFooter").innerHTML = `<button class="modal-btn primary" onclick="closePopup()">OK</button>`;
  document.getElementById("customModal").style.display = "flex";
}
function openConfirmPopup(t, m, onYes) {
  document.getElementById("popupTitle").innerText = t;
  document.getElementById("popupMessage").innerHTML = m;
  const f = document.getElementById("modalFooter"); f.innerHTML = "";
  const c = document.createElement("button"); c.className = "modal-btn secondary"; c.innerText = "Cancel"; c.onclick = closePopup;
  const y = document.createElement("button"); y.className = "modal-btn primary"; y.innerText = "Yes"; y.onclick = () => { closePopup(); onYes(); };
  f.appendChild(c); f.appendChild(y);
  document.getElementById("customModal").style.display = "flex";
}
function closePopup() { document.getElementById("customModal").style.display = "none"; }
function showToast(msg) {
  const t = document.getElementById("toast"); t.innerText = msg; t.style.display = "block";
  setTimeout(() => t.style.display = "none", 2200);
}
