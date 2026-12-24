// ==========================================
// TSE SUPPORT APP - PRO EDITION (ALL UPGRADES)
// ==========================================
const API_URL = "https://script.google.com/macros/s/AKfycby0ARNN_MgSL7IgeNuVsROQP1BD-6S1CbnctXiJC-HbQQCTdUpoaIOujQTy3wW5m8vxPw/exec";

const KEY_USER = "TSE_USER";
const KEY_DEVICE = "TSE_DEVICE_ID";
const KEY_DARK = "TSE_DARK_MODE";

let APP = {
  lastUpdate: "",
  config: {},
  raw: null,
  suggested: []
};

let currentSuggList = [];
let filteredActData = [], actPage = 1, actPerPage = 50;
let filteredUpData = [], upPage = 1, upPerPage = 50;
let debounceTimer = null;
let currentScreen = "home";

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

// --- SEARCH CLEAR (×) HELPERS ---
function toggleClearX(inputEl) {
  const btn = inputEl.parentElement.querySelector(".clear-x");
  if (btn) btn.style.display = inputEl.value ? "block" : "none";
}
function clearInput(id, callback) {
  const el = document.getElementById(id);
  if (el) {
    el.value = "";
    toggleClearX(el);
    el.focus();
  }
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

// --- DEVICE ID ---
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

// --- MOBILE BACK BUTTON (NO EXIT POPUP) ---
function pushNavState(sectionName) {
  currentScreen = sectionName;
  history.pushState({ screen: sectionName }, "", "#" + sectionName);
}

function lockHomeState() {
  currentScreen = "home";
  history.replaceState({ screen: "home" }, "", "#home");
}

window.addEventListener("popstate", function () {
  if (document.getElementById("customModal").style.display === "flex") {
    closePopup();
    history.pushState({ screen: currentScreen }, "", "#" + currentScreen);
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
    APP = cached;
    APP.suggested = computeSuggestedOrders(APP.raw);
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

function updateSummaryStrip() {
  const actCount = (APP.raw && APP.raw.activation && APP.raw.activation.rows) ? APP.raw.activation.rows.length : 0;
  const suggCount = (APP.suggested) ? APP.suggested.length : 0;
  const actEl = document.getElementById("sumActCount");
  const suggEl = document.getElementById("sumSuggCount");
  if (actEl) actEl.innerText = actCount;
  if (suggEl) suggEl.innerText = suggCount;
}

function showLogin() {
  hideAll();
  currentScreen = "login";
  document.getElementById("login-section").style.display = "flex";
}

function showHome() {
  hideAll();
  document.getElementById("home-section").style.display = "flex";
  lockHomeState();
}

function hideAll() {
  [
    "login-section", "home-section", "suggested-section", "report-section",
    "dealer-section", "model-section", "upgrade-section",
    "target-menu-section", "target-detail-section", "npo-section"
  ].forEach(id => document.getElementById(id).style.display = "none");
}

// --- LOGIN ---
async function doLogin() {
  const userId = document.getElementById("loginUserId").value.trim();
  const pin = document.getElementById("loginPin").value.trim();
  if (!userId || !pin) {
    openPopup("Required", "User ID ane PIN banne nakho.");
    return;
  }
  const deviceId = getOrCreateDeviceId();
  showSync("Verifying Device...", "Checking your credentials");
  try {
    const res = await callAPI({ action: "login", userId, pin, deviceId });
    hideSync();
    if (res.status === "ok") {
      localStorage.setItem(KEY_USER, JSON.stringify({ userId, pin, userName: res.userName }));
      document.getElementById("user-greeting").innerText = "Welcome, " + (res.userName || userId);
      showHome();
      smartSync(true);
    } else {
      openPopup("Access Denied", res.message || "Login failed");
    }
  } catch (e) {
    hideSync();
    openPopup("Error", "Server sathe connect nathi thayu. Internet check karo.");
  }
}

function confirmLogout() {
  openConfirmPopup("Logout?", "Tame logout karva mago chho?", () => {
    localStorage.removeItem(KEY_USER);
    showLogin();
  });
}

// --- SMART AUTO-SYNC ---
async function smartSync(forceDownload = false) {
  const user = getSavedUser();
  if (!user) { showLogin(); return; }
  if (!navigator.onLine) {
    if (forceDownload) openPopup("Offline", "Internet connection check karo.");
    return;
  }

  const deviceId = getOrCreateDeviceId();
  showSync("Checking Server...", "Comparing version for updates");

  try {
    const check = await callAPI({ action: "check", userId: user.userId, pin: user.pin, deviceId });
    if (check.status === "auth_error") {
      hideSync();
      localStorage.removeItem(KEY_USER);
      openPopup("Session Blocked", check.message || "Access revoked.");
      showLogin();
      return;
    }

    if (check.status === "ok") {
      APP.config = check.config || {};
      applyButtonVisibility();

      const serverTime = check.lastUpdate || "";
      const hasNewData = !APP.raw || forceDownload || (serverTime !== APP.lastUpdate);

      if (!hasNewData) {
        APP.lastUpdate = serverTime;
        updateFooter();
        document.getElementById("sync-status-title").innerText = "You are Up to Date!";
        document.getElementById("sync-status-sub").innerText = "Opening latest data instantly...";
        await dbSet("app_data", { lastUpdate: APP.lastUpdate, config: APP.config, raw: APP.raw });
        setTimeout(hideSync, 500);
        return;
      }

      document.getElementById("sync-status-title").innerText = "New Data Found!";
      document.getElementById("sync-status-sub").innerText = "Downloading latest updates...";

      const syncRes = await callAPI({ action: "sync", userId: user.userId, pin: user.pin, deviceId });
      if (syncRes.status === "ok") {
        APP.lastUpdate = syncRes.lastUpdate;
        APP.config = syncRes.config || {};
        APP.raw = syncRes.data;
        APP.suggested = computeSuggestedOrders(APP.raw);
        await dbSet("app_data", { lastUpdate: APP.lastUpdate, config: APP.config, raw: APP.raw });
        applyButtonVisibility();
        updateFooter();
        updateSummaryStrip();
        hideSync();
        showToast("Data Updated Successfully!");
      } else {
        hideSync();
        openPopup("Sync Error", syncRes.message || "Update failed");
      }
    } else {
      hideSync();
      openPopup("Error", check.message || "Check failed");
    }
  } catch (e) {
    hideSync();
    if (forceDownload) openPopup("Connection Error", "Server response nathi aavyu.");
  }
}

// --- CLIENT-SIDE SUGGESTED ORDER ---
function computeSuggestedOrders(raw) {
  if (!raw || !raw.activation || !raw.stock) return [];

  const smartFilter = (raw.settings && raw.settings.smartFilter) ? raw.settings.smartFilter.toLowerCase() : "all";
  const distSet = new Set(raw.distAvailable || []);
  const priceMap = (raw.demo && raw.demo.priceMap) ? raw.demo.priceMap : {};
  const demoAllocSet = new Set((raw.demo && raw.demo.alloc) ? raw.demo.alloc : []);

  const limitTime = Date.now() - (30 * 86400000);
  const salesMap = {};
  const dealerNameMap = {};

  raw.activation.rows.forEach(r => {
    const rDate = r[4];
    const code = String(r[5] || "").trim();
    const model = String(r[3] || "").trim();
    const name = r[2];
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

  const allKeys = new Set([...Object.keys(salesMap), ...demoAllocSet]);
  const result = [];

  allKeys.forEach(key => {
    const [code, model] = key.split("|");
    const salesCount = salesMap[key] || 0;
    const reqSalesStock = Math.ceil((salesCount / 30) * 15);
    let reqDemoStock = 0;
    if (demoAllocSet.has(key)) {
      const price = priceMap[model] || 0;
      reqDemoStock = (price > 30000) ? 1 : 5;
    }
    const currStock = stockMap[key] || 0;
    const suggSales = reqSalesStock - currStock;
    const suggDemo = reqDemoStock - currStock;
    const finalQty = Math.max(suggSales, suggDemo);
    const isDemo = (suggDemo > suggSales) && (suggDemo > 0);
    const isDistAvailable = distSet.has(model);

    if (smartFilter === "stock" && !isDistAvailable) return;
    if (finalQty > 0) {
      result.push({
        dealer: dealerNameMap[code] || code,
        model, qty: finalQty, currStock, isDistAvailable, isDemo
      });
    }
  });

  result.sort((a, b) => a.dealer.localeCompare(b.dealer) || a.model.localeCompare(b.model));
  return result;
}

// --- CONFIG & NAVIGATION ---
function applyButtonVisibility() {
  if (!APP.config) return;
  const map = {
    "Suggested Order": "btn-suggested",
    "Activation Report": "btn-activation",
    "Dealer Wise Stock": "btn-dealer",
    "Model Wise Stock": "btn-model",
    "Target vs Achievement": "btn-target",
    "Upgrade Models": "btn-upgrade"
  };
  for (const name in map) {
    const el = document.getElementById(map[name]);
    if (el && APP.config[name]) {
      el.style.display = (String(APP.config[name].status).trim().toLowerCase() === "hide") ? "none" : "flex";
    }
  }
}

function checkAndGo(btnName, cb) {
  if (!APP.raw) { openPopup("No Data", "Pela data sync kari lo."); return; }
  if (APP.config && APP.config[btnName]) {
    const status = String(APP.config[btnName].status).trim().toLowerCase();
    if (status === "disable") {
      openPopup("Maintenance", APP.config[btnName].msg || "Feature Disabled");
      return;
    }
    if (status === "hide") return;
  }
  cb();
}

function goBackToHome() {
  hideAll();
  currentScreen = "home";
  document.getElementById("home-section").style.display = "flex";
}

function goBackToTargetMenu() {
  hideAll();
  currentScreen = "target-menu";
  document.getElementById("target-menu-section").style.display = "flex";
}

function updateFooter() {
  const txt = APP.lastUpdate || "Not Synced";
  document.getElementById("footer-update").innerHTML = `<span class="material-icons" style="font-size:13px;">update</span> Last Update: ${txt}`;
}

// --- 1. SUGGESTED ORDER + COPY + WHATSAPP ---
function getFormattedOrderText() {
  const dealer = document.getElementById("suggDealerInput").value.trim();
  let text = `*Suggested Order*\nDealer: ${dealer}\n------------------\n`;
  currentSuggList.forEach(r => {
    text += `${r.model} — Qty: ${r.qty} (Stock: ${r.currStock})\n`;
  });
  return text;
}

function openSuggestedSection() {
  hideAll();
  pushNavState("suggested");
  document.getElementById("suggested-section").style.display = "flex";
  const dealers = Array.from(new Set(APP.suggested.map(r => r.dealer))).sort();
  document.getElementById("suggDealerList").innerHTML = dealers.map(d => `<option value="${d}">`).join("");
  resetSuggestedInputs();
}

function filterSuggByDealer() {
  const dealer = document.getElementById("suggDealerInput").value.trim();
  const tbody = document.getElementById("suggTableBody");
  const copyBtn = document.getElementById("copyOrderBtn");
  const waBtn = document.getElementById("waOrderBtn");
  if (!dealer) {
    copyBtn.style.display = "none";
    waBtn.style.display = "none";
    tbody.innerHTML = startHTML("Select a Dealer");
    return;
  }
  currentSuggList = APP.suggested.filter(r => r.dealer === dealer);
  if (!currentSuggList.length) {
    copyBtn.style.display = "none";
    waBtn.style.display = "none";
    tbody.innerHTML = emptyHTML("No Order Suggestions");
    return;
  }
  copyBtn.style.display = "flex";
  waBtn.style.display = "flex";
  tbody.innerHTML = currentSuggList.map(r => {
    const color = r.isDistAvailable ? "color:#dc2626; font-weight:800;" : "font-weight:500;";
    const demoTag = r.isDemo ? `<div style="font-size:10px; color:#f59e0b; font-weight:600;">(Demo Model)</div>` : "";
    return `<tr><td style="${color}">${r.model}${demoTag}</td><td style="text-align:center; color:var(--text-sec);">${r.currStock}</td><td style="text-align:center; font-weight:800; color:var(--primary); font-size:15px;">${r.qty}</td></tr>`;
  }).join("");
}

function copySuggestedOrder() {
  if (!currentSuggList.length) return;
  const text = getFormattedOrderText();
  navigator.clipboard.writeText(text).then(() => showToast("Order Copied!"))
    .catch(() => openPopup("Copy Text", text.replace(/\n/g, "<br>")));
}

function shareOrderWhatsApp() {
  if (!currentSuggList.length) return;
  const text = getFormattedOrderText();
  window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank");
}

function resetSuggestedInputs() {
  const el = document.getElementById("suggDealerInput");
  el.value = "";
  toggleClearX(el);
  document.getElementById("copyOrderBtn").style.display = "none";
  document.getElementById("waOrderBtn").style.display = "none";
  currentSuggList = [];
  document.getElementById("suggTableBody").innerHTML = startHTML("Select a Dealer to View Order");
}

// --- 2. ACTIVATION REPORT ---
function openReportSection() {
  hideAll();
  pushNavState("activation");
  document.getElementById("report-section").style.display = "flex";
  renderHeaders("actTable", APP.raw.activation.headers);
  resetActInputs();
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
  filteredActData = temp;
  actPage = 1;
  document.getElementById("actTotalCount").innerText = filteredActData.length;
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
function changeActPage(dir) {
  actPage += dir; renderActTable();
  document.querySelector("#report-section .table-wrapper").scrollTop = 0;
}
function updateActPagination() {
  const total = Math.ceil(filteredActData.length / actPerPage) || 1;
  document.getElementById("actPageInfo").innerText = `Page ${actPage} / ${total}`;
  document.getElementById("actPrevBtn").disabled = actPage === 1;
  document.getElementById("actNextBtn").disabled = actPage === total;
}
function resetActInputs() {
  document.getElementById("startDate").value = "";
  document.getElementById("endDate").value = "";
  const s = document.getElementById("actSearch"); s.value = ""; toggleClearX(s);
  document.getElementById("actTotalCount").innerText = "0";
  filteredActData = []; actPage = 1;
  document.getElementById("actTableBody").innerHTML = startHTML("Select Date Range & Click GO");
  updateActPagination();
}

// --- 3. DEALER STOCK ---
function openDealerSection() {
  hideAll();
  pushNavState("dealer");
  document.getElementById("dealer-section").style.display = "flex";
  renderHeaders("dealerTable", APP.raw.stock.headers.dealer);
  const dealers = Array.from(new Set(APP.raw.stock.rows.map(s => s[1]).filter(Boolean))).sort();
  document.getElementById("dealerList").innerHTML = dealers.map(d => `<option value="${d}">`).join("");
  resetDealerInputs();
}
function filterDealerTable() {
  const d = document.getElementById("dealerInput").value.trim();
  const tbody = document.getElementById("dealerTableBody");
  if (!d) { tbody.innerHTML = startHTML("Type Dealer Name"); return; }
  const rows = APP.raw.stock.rows
    .filter(s => s[1] === d && Number(s[2]) !== 0)
    .sort((a, b) => (a[3] || "").localeCompare(b[3] || ""));
  if (!rows.length) { tbody.innerHTML = emptyHTML("No Stock / Invalid Dealer"); return; }
  tbody.innerHTML = rows.map(r => `<tr><td>${r[2]}</td><td>${r[3]}</td></tr>`).join("");
}
function resetDealerInputs() {
  const el = document.getElementById("dealerInput"); el.value = ""; toggleClearX(el);
  document.getElementById("dealerTableBody").innerHTML = startHTML("Type to Search Dealer");
}

// --- 4. MODEL STOCK ---
function openModelSection() {
  hideAll();
  pushNavState("model");
  document.getElementById("model-section").style.display = "flex";
  renderHeaders("modelTable", APP.raw.stock.headers.model);
  const models = Array.from(new Set(APP.raw.stock.rows.map(s => s[3]).filter(Boolean))).sort();
  document.getElementById("modelList").innerHTML = models.map(m => `<option value="${m}">`).join("");
  resetModelInputs();
}
function filterModelTable() {
  const m = document.getElementById("modelInput").value.trim();
  const tbody = document.getElementById("modelTableBody");
  if (!m) { tbody.innerHTML = startHTML("Select Model"); return; }
  const rows = APP.raw.stock.rows.filter(s => s[3] === m && Number(s[2]) !== 0);
  if (!rows.length) { tbody.innerHTML = emptyHTML("No Stock"); return; }
  tbody.innerHTML = rows.map(r => `<tr><td>${r[3]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("");
}
function resetModelInputs() {
  const el = document.getElementById("modelInput"); el.value = ""; toggleClearX(el);
  document.getElementById("modelTableBody").innerHTML = startHTML("Search Model");
}

// --- 5. UPGRADE MODELS ---
function openUpgradeSection() {
  hideAll();
  pushNavState("upgrade");
  document.getElementById("upgrade-section").style.display = "flex";
  const h = APP.raw.upgrade.headers;
  const mapIdx = [3, 0, 1, 2], ids = ["upSearchD", "upSearchA", "upSearchB", "upSearchC"], lists = ["listD", "listA", "listB", "listC"];
  document.getElementById("upHeaderTitles").innerHTML = mapIdx.map(i => `<th>${h[i] || "Col"}</th>`).join("");
  document.getElementById("upHeaderInputs").innerHTML = mapIdx.map((_, i) => `<th><input list="${lists[i]}" id="${ids[i]}" placeholder="Search..." oninput="debouncedUpFilter()" autocomplete="off"></th>`).join("");
  resetUpgradeInputs();
}
function debouncedUpFilter() { clearTimeout(debounceTimer); debounceTimer = setTimeout(applyUpgradeFilters, 250); }
function applyUpgradeFilters() {
  const vA = document.getElementById("upSearchA").value.toLowerCase();
  const vB = document.getElementById("upSearchB").value.toLowerCase();
  const vC = document.getElementById("upSearchC").value.toLowerCase();
  const vD = document.getElementById("upSearchD").value.toLowerCase();
  filteredUpData = APP.raw.upgrade.rows.filter(r =>
    (!vA || String(r[0]).toLowerCase().includes(vA)) &&
    (!vB || String(r[1]).toLowerCase().includes(vB)) &&
    (!vC || String(r[2]).toLowerCase().includes(vC)) &&
    (!vD || String(r[3]).toLowerCase().includes(vD))
  );
  upPage = 1; renderUpgradeTable();
}
function populateUpgradeLists(rows) {
  const sets = [new Set(), new Set(), new Set(), new Set()];
  rows.forEach(r => { for (let i = 0; i < 4; i++) if (r[i]) sets[i].add(r[i]); });
  ["listA", "listB", "listC", "listD"].forEach((id, i) => {
    document.getElementById(id).innerHTML = Array.from(sets[i]).sort().slice(0, 400).map(v => `<option value="${v}">`).join("");
  });
}
function renderUpgradeTable() {
  const tbody = document.getElementById("upgradeTableBody");
  if (!filteredUpData.length) {
    tbody.innerHTML = emptyHTML("No Matches");
    document.getElementById("pageInfo").innerText = "0 / 0";
    return;
  }
  const start = (upPage - 1) * upPerPage;
  tbody.innerHTML = filteredUpData.slice(start, start + upPerPage)
    .map(r => `<tr><td>${r[3]}</td><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("");
  const total = Math.ceil(filteredUpData.length / upPerPage) || 1;
  document.getElementById("pageInfo").innerText = `Page ${upPage} / ${total}`;
  document.getElementById("prevBtn").disabled = upPage === 1;
  document.getElementById("nextBtn").disabled = upPage === total;
}
function changeUpgradePage(dir) {
  upPage += dir; renderUpgradeTable();
  document.querySelector("#upgrade-section .table-wrapper").scrollTop = 0;
}
function resetUpgradeInputs() {
  ["upSearchA", "upSearchB", "upSearchC", "upSearchD"].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = "";
  });
  filteredUpData = APP.raw.upgrade.rows; upPage = 1;
  populateUpgradeLists(filteredUpData); renderUpgradeTable();
}

// --- 6. TARGET & NPO ---
function openTargetMenu() {
  hideAll();
  pushNavState("target-menu");
  document.getElementById("target-menu-section").style.display = "flex";
  const container = document.getElementById("target-btn-container");
  container.innerHTML = "";
  const btns = APP.raw.target.buttons || ["Report 1", "Report 2", "Report 3", "Report 4"];
  btns.forEach((name, idx) => {
    if (APP.config && APP.config[name] && String(APP.config[name].status).trim().toLowerCase() === "hide") return;
    const btn = document.createElement("button");
    btn.className = "menu-card";
    const icon = idx === 0 ? "pie_chart" : (idx === 1 ? "campaign" : "show_chart");
    btn.innerHTML = `<span class="material-icons">${icon}</span><span class="label">${name || "Report " + (idx + 1)}</span>`;
    const action = idx === 0 ? () => openTargetDetail(name) : (idx === 1 ? openNpoSection : () => openPopup(name, "Feature Coming Soon"));
    btn.onclick = () => checkAndGo(name, action);
    container.appendChild(btn);
  });
}
function openTargetDetail(title) {
  hideAll();
  pushNavState("target-detail");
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
  tbody.innerHTML = APP.raw.target.labels.map(l =>
    `<tr><td style="background:var(--surface-alt); font-weight:600; color:var(--text-sec);">${l.label}</td><td style="font-weight:700; color:var(--primary);">${rec.cols[l.colIdx]}</td></tr>`
  ).join("");
}
function resetTargetSearch() {
  const el = document.getElementById("tgtInput"); el.value = ""; toggleClearX(el);
  document.getElementById("targetTableBody").innerHTML = startHTML("Select Name from List");
}

function openNpoSection() {
  hideAll();
  pushNavState("npo");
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
  tbody.innerHTML = APP.raw.npo.headers.map((h, i) => h ?
    `<tr><td style="background:var(--surface-alt); font-weight:600; color:var(--text-sec);">${h}</td><td style="font-weight:700; color:var(--primary);">${rec.row[i] || "-"}</td></tr>` : ""
  ).join("");
}
function resetNpoSearch() {
  const el = document.getElementById("npoInput"); el.value = ""; toggleClearX(el);
  document.getElementById("npoTableBody").innerHTML = startHTML("Select NPO from List");
}

// --- UI UTILS ---
function renderHeaders(id, headers) {
  document.querySelector(`#${id} thead tr`).innerHTML = headers.map(h => `<th>${h}</th>`).join("");
}
function startHTML(msg) { return `<tr><td colspan="100%"><div class="empty-state"><span class="material-icons empty-icon" style="color:var(--primary); opacity:1;">touch_app</span><div class="empty-text">${msg}</div></div></td></tr>`; }
function emptyHTML(msg) { return `<tr><td colspan="100%"><div class="empty-state"><span class="material-icons empty-icon">search_off</span><div class="empty-text">${msg}</div></div></td></tr>`; }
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
  const f = document.getElementById("modalFooter");
  f.innerHTML = "";
  const c = document.createElement("button"); c.className = "modal-btn secondary"; c.innerText = "Cancel"; c.onclick = closePopup;
  const y = document.createElement("button"); y.className = "modal-btn primary"; y.innerText = "Yes"; y.onclick = () => { closePopup(); onYes(); };
  f.appendChild(c); f.appendChild(y);
  document.getElementById("customModal").style.display = "flex";
}
function closePopup() { document.getElementById("customModal").style.display = "none"; }
function showToast(msg) {
  const t = document.getElementById("toast");
  t.innerText = msg;
  t.style.display = "block";
  setTimeout(() => t.style.display = "none", 2200);
}
