"use strict";

const state = {
  commands: [],
  guilds: [],
  guildId: localStorage.getItem("devbot_guild_id") || "",
  roles: [],
  channels: [],
  roleStatus: "idle",
  rolesError: "",
  channelStatus: "idle",
  channelsError: "",
  automodStatus: "idle",
  automodError: "",
  editingName: null,
  aliasesDraft: [],
  pickers: {},
  recent: [],
  me: null,
  commandsHint: "",
  search: { "general-cmds": "", "mod-cmds": "" },
  filter: { "general-cmds": "all", "mod-cmds": "all" },
  statusTimer: null,
  settings: { auto_role_id: "", language: "en" },
  automod: [],
  automodDraft: {},
  automodOpen: new Set(),
  logDrafts: {},
  logSearch: "",
  logFilter: "all",
  tickets: emptyTickets(),
  applications: emptyApplicationsState(),
  autoReply: emptyAutoReplyState(),
  leveling: {
    status: "idle",
    error: "",
    saving: false,
    message: "",
    messageKind: "",
    settings: null,
    board: { status: "idle", error: "", users: [], total: 0 },
  },
  welcome: {
    status: "idle",
    error: "",
    saving: false,
    message: "",
    messageKind: "",
    guildId: "",
    settings: null,
    preview: { status: "idle", url: "", error: "", key: "" },
  },
  members: null,
  membersGuildId: "",
  dashLang: localStorage.getItem("devbot_dash_lang") || "en",
  tab: "overview",
  lastStatus: null,
  view: null,
};

const $ = (id) => document.getElementById(id);

const guildSelect = $("guildSelect");

const TAB_META = {
  overview: { titleKey: "tab.overview.title", subKey: "tab.overview.sub" },
  general: { titleKey: "tab.general.title", subKey: "tab.general.sub" },
  automod: { titleKey: "tab.automod.title", subKey: "tab.automod.sub" },
  "general-cmds": { titleKey: "tab.generalCmds.title", subKey: "tab.generalCmds.sub" },
  "mod-cmds": { titleKey: "tab.modCmds.title", subKey: "tab.modCmds.sub" },
  logs: { titleKey: "tab.logs.title", subKey: "tab.logs.sub" },
  tickets: { titleKey: "tab.tickets.title", subKey: "tab.tickets.sub" },
  welcome: { titleKey: "tab.welcome.title", subKey: "tab.welcome.sub" },
  leveling: { titleKey: "tab.leveling.title", subKey: "tab.leveling.sub" },
  applications: { titleKey: "tab.applications.title", subKey: "tab.applications.sub" },
  "auto-reply": { titleKey: "tab.autoReply.title", subKey: "tab.autoReply.sub" },
};

/* ---------- Utilities ---------- */

function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

function hexColor(num) {
  if (!num) return "#94a3b8";
  return `#${Number(num).toString(16).padStart(6, "0")}`;
}

function channelPrefix(type) {
  if (type === 2) return "🔊";
  if (type === 15) return "💬";
  if (type === 5) return "📢";
  if (type === 4) return "🗂";
  return "#";
}

function notify(msg, isError = false) {
  const toast = $("toast");
  toast.textContent = msg;
  toast.classList.toggle("error", isError);
  toast.classList.remove("hidden");
  clearTimeout(notify._timer);
  notify._timer = setTimeout(() => toast.classList.add("hidden"), 4200);
}

async function apiFetch(url, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  let res;
  try {
    res = await fetch(url, { cache: "no-store", ...options, headers });
  } catch {
    throw new Error("Cannot reach the panel server.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `Request failed (${res.status})`);
  return data;
}

function pushRecent(text) {
  state.recent.unshift({ text, at: new Date().toLocaleTimeString() });
  state.recent = state.recent.slice(0, 8);
  renderRecent();
}

function renderRecent() {
  const el = $("recentList");
  if (!el) return;
  if (!state.recent.length) {
    el.innerHTML = `<div class="empty-state small">${escapeHtml(dt("recent.empty"))}</div>`;
    return;
  }
  el.innerHTML = state.recent
    .map((r) => `<div class="recent-item"><b>${escapeHtml(r.text)}</b><span>${escapeHtml(r.at)}</span></div>`)
    .join("");
}

const DASH_LANG_LABELS = { en: "English", ar: "العربية", de: "Deutsch" };

// Overview shows the state of every bot feature for the selected server.
function renderOverview() {
  const setText = (id, text) => {
    const el = $(id);
    if (el) el.textContent = text;
  };
  const hasServer = Boolean(state.guildId);
  const dash = "—";
  const automodTotal = typeof AUTOMOD_FEATURES !== "undefined" ? AUTOMOD_FEATURES.length : 0;
  const amActive = automodTotal
    ? AUTOMOD_FEATURES.filter((f) => state.automodDraft?.[f.key]?.enabled).length
    : 0;
  const drafts = state.logDrafts || {};
  const logKeys = Object.keys(drafts);
  const logActive = logKeys.filter((k) => drafts[k]?.enabled).length;
  const tk = state.tickets || {};
  const cmds = state.commands || [];
  const cmdOn = cmds.filter((c) => c.enabled).length;
  const genOn = cmds.filter((c) => c.category === "general" && c.enabled).length;
  const genAll = cmds.filter((c) => c.category === "general").length;
  const modOn = cmds.filter((c) => c.category === "moderation" && c.enabled).length;
  const modAll = cmds.filter((c) => c.category === "moderation").length;
  const lang = state.settings?.language || state.dashLang || "en";
  const langLabel = DASH_LANG_LABELS[lang] || lang;
  const roleId = state.settings?.auto_role_id || "";
  const role = roleId ? (state.roles || []).find((r) => String(r.id) === String(roleId)) : null;
  const roleLabel = roleId ? (role ? `@${role.name}` : dt("glance.none")) : dt("glance.off");

  setText("ovQuickGeneral", hasServer ? langLabel : dash);
  setText("ovQuickAutomod", hasServer && automodTotal ? `${amActive}/${automodTotal}` : dash);
  setText("ovQuickGeneralCmds", cmds.length ? `${genOn}/${genAll}` : dash);
  setText("ovQuickModCmds", cmds.length ? `${modOn}/${modAll}` : dash);
  setText("ovQuickLogs", hasServer && logKeys.length ? `${logActive}/${logKeys.length}` : dash);
  setText("ovQuickTickets", hasServer && tk.loaded ? String(tk.ticketsCount || 0) : dash);

  setText("ovGlanceAutoRole", hasServer ? roleLabel : dash);
  setText("ovGlanceLanguage", hasServer ? langLabel : dash);
  setText("ovGlanceAutomod", hasServer && automodTotal ? dt("glance.automodN", { n: amActive, t: automodTotal }) : dash);
  setText("ovGlanceLogs", hasServer && logKeys.length ? dt("glance.logsN", { n: logActive }) : dash);
  setText("ovGlanceTickets", hasServer && tk.loaded ? dt("glance.ticketsN", { n: tk.ticketsCount || 0, c: (tk.categories || []).length }) : dash);
  setText("ovGlanceCommands", cmds.length ? dt("glance.commandsN", { n: cmdOn, t: cmds.length }) : dash);
  const lvReady = hasServer && state.leveling.status === "ready" && state.leveling.settings;
  const lvState = lvReady ? (state.leveling.settings.enabled ? dt("glance.on") : dt("glance.off")) : dash;
  setText("ovQuickLeveling", lvState);
  setText("ovGlanceLeveling", lvState);
  const apReady = hasServer && state.applications?.status === "ready" && state.applications.data;
  const apState = apReady
    ? dt("applications.badgePending", { n: applicationPendingCount() })
    : dash;
  setText("ovQuickApplications", apState);
  setText("ovGlanceApplications", apState);
  const wlReady = hasServer && state.welcome.status === "ready" && state.welcome.settings;
  const wlState = wlReady ? (state.welcome.settings.enabled ? dt("glance.on") : dt("glance.off")) : dash;
  setText("ovQuickWelcome", wlState);
  setText("ovGlanceWelcome", wlState);
  const arReady = hasServer && state.autoReply.status === "ready" && state.autoReply.data;
  const arRules = arReady ? state.autoReply.data.rules || [] : [];
  const arOn = arRules.filter((r) => r.enabled).length;
  const arState = arReady ? dt("glance.autoReplyN", { n: arOn, t: arRules.length }) : dash;
  setText("ovQuickAutoReply", arState);
  setText("ovGlanceAutoReply", arState);
  const memberCount =
    hasServer && state.membersGuildId === String(state.guildId) && Number.isFinite(state.members)
      ? state.members
      : null;
  setText("statMembers", memberCount === null ? dash : memberCount.toLocaleString("en-US"));
  // Main language of the selected server: the language the bot replies in there.
  setText("statLanguage", hasServer ? langLabel : dash);
}

/* ---------- Navigation ---------- */

const TAB_IDS = Object.keys(TAB_META);

// Tabs live in the URL hash (#/automod) so a refresh reopens the same page.
function readRouteTab(hash) {
  const match = /^#\/([\w-]+)$/.exec(String(hash || ""));
  return match && TAB_IDS.includes(match[1]) ? match[1] : "";
}

function initialTab() {
  const fromHash = readRouteTab(window.location.hash);
  if (fromHash) return fromHash;
  const fromQuery = new URLSearchParams(window.location.search).get("tab");
  if (fromQuery && TAB_IDS.includes(fromQuery)) return fromQuery;
  const saved = localStorage.getItem("devbot_tab");
  return TAB_IDS.includes(saved) ? saved : "overview";
}

function syncTabUrl() {
  if (state.view !== "app") return;
  const url = new URL(window.location.href);
  url.searchParams.delete("tab");
  const hash = `#/${state.tab}`;
  const next = `${url.pathname}${url.search}${hash}`;
  if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== next) {
    window.history.replaceState(window.history.state, "", next);
  }
}

function currentReturnPath() {
  const url = new URL(window.location.href);
  url.searchParams.delete("login");
  url.searchParams.delete("auth_error");
  let hash = url.hash;
  if (state.view === "app" || readRouteTab(hash)) hash = `#/${state.tab}`;
  return `${url.pathname}${url.search}${hash}`;
}

// Login links carry the current page so the user comes back after Discord login.
function decorateLoginLinks() {
  const next = currentReturnPath();
  document.querySelectorAll('a[href^="/auth/login"]').forEach((a) => {
    const url = new URL(a.getAttribute("href"), window.location.origin);
    if (url.origin !== window.location.origin || url.pathname !== "/auth/login") return;
    url.searchParams.set("next", next);
    a.setAttribute("href", `${url.pathname}${url.search}`);
  });
}

document.addEventListener(
  "click",
  (e) => {
    const a = e.target.closest?.('a[href^="/auth/login"]');
    if (!a) return;
    const url = new URL(a.getAttribute("href"), window.location.origin);
    if (url.origin !== window.location.origin || url.pathname !== "/auth/login") return;
    url.searchParams.set("next", currentReturnPath());
    a.setAttribute("href", `${url.pathname}${url.search}`);
  },
  true,
);

function setTab(tab, { updateUrl = true } = {}) {
  const next = TAB_IDS.includes(tab) ? tab : "overview";
  state.tab = next;
  localStorage.setItem("devbot_tab", next);
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === next));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === `tab-${next}`));
  const meta = TAB_META[next];
  $("pageTitle").textContent = dt(meta.titleKey);
  $("pageSubtitle").textContent = dt(meta.subKey);
  if (updateUrl) syncTabUrl();
  decorateLoginLinks();
  closeSidebar();
  if (next === "welcome") {
    renderWelcome();
    scheduleWelcomePreview();
  }
  if (next === "applications") renderApplications();
  if (next === "auto-reply") renderAutoReply();
}

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => setTab(btn.dataset.tab));
});

document.querySelectorAll("[data-open-tab]").forEach((btn) => {
  btn.addEventListener("click", () => setTab(btn.dataset.openTab));
});

window.addEventListener("hashchange", () => {
  const tab = readRouteTab(window.location.hash);
  if (tab && state.view === "app") setTab(tab, { updateUrl: false });
});

function openSidebar() {
  $("sidebar").classList.add("open");
  $("sidebarBackdrop").classList.add("show");
}
function closeSidebar() {
  $("sidebar").classList.remove("open");
  $("sidebarBackdrop").classList.remove("show");
}
$("openSidebarBtn").addEventListener("click", openSidebar);
$("closeSidebarBtn").addEventListener("click", closeSidebar);
$("sidebarBackdrop").addEventListener("click", closeSidebar);

/* ---------- Landing page / app view ---------- */

function showView(view) {
  state.view = view;
  $("landing").classList.toggle("hidden", view !== "landing");
  $("app").classList.toggle("hidden", view !== "app");
  $("guestHomeBtn").classList.toggle("hidden", view !== "app" || Boolean(state.me?.authenticated));
  syncTabUrl();
  decorateLoginLinks();
  window.scrollTo(0, 0);
}

$("landingOpenDashboard").addEventListener("click", () => {
  window.history.replaceState({}, "", "#dashboard");
  showView("app");
});

$("guestHomeBtn").addEventListener("click", () => {
  window.history.replaceState({}, "", window.location.pathname);
  showView("landing");
});

$("landingBrand").addEventListener("click", (e) => {
  if (!state.me?.authenticated) {
    e.preventDefault();
    window.history.replaceState({}, "", window.location.pathname);
    showView("landing");
  }
});

/* ---------- Command config persistence ---------- */

async function saveCommandField(name, patch) {
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!guildId) throw new Error("Select a server first.");
  return apiFetch(`/api/commands/${encodeURIComponent(name)}`, {
    method: "PUT",
    body: JSON.stringify({ ...patch, guildId }),
  });
}

function toPayload(cmd, overrides = {}) {
  return {
    enabled: Boolean(cmd.enabled),
    admin_only: Boolean(cmd.admin_only),
    aliases: (cmd.aliases || []).map(String),
    enabled_roles: (cmd.enabled_roles || []).map(String),
    disabled_roles: (cmd.disabled_roles || []).map(String),
    enabled_channels: (cmd.enabled_channels || []).map(String),
    disabled_channels: (cmd.disabled_channels || []).map(String),
    auto_delete_bot_reply: Boolean(cmd.auto_delete_bot_reply),
    auto_delete_command_message: Boolean(cmd.auto_delete_command_message),
    ...overrides,
  };
}

/* ---------- Pickers ---------- */

function createMultiPicker(containerId, kind) {
  const root = $(containerId);
  root.innerHTML = `
    <div class="picker-box">
      <div class="chips"></div>
      <input class="picker-search" placeholder="${kind === "role" ? "Select roles…" : "Select channels…"}" autocomplete="off" />
    </div>
    <div class="picker-menu hidden"></div>
  `;
  const box = root.querySelector(".picker-box");
  const chipsEl = root.querySelector(".chips");
  const input = root.querySelector(".picker-search");
  const menu = root.querySelector(".picker-menu");

  const picker = {
    kind,
    selected: new Set(),
    isOpen: false,
    setSelected(ids) {
      this.selected = new Set((ids || []).map(String));
      this.render();
    },
    getSelected() {
      return Array.from(this.selected);
    },
    items() {
      return this.kind === "role" ? state.roles : state.channels;
    },
    labelFor(item) {
      return this.kind === "role" ? `@${item.name}` : `${channelPrefix(item.type)} ${item.name}`;
    },
    render() {
      const items = this.items();
      const byId = new Map(items.map((it) => [String(it.id), it]));

      chipsEl.innerHTML = Array.from(this.selected)
        .map((id) => {
          const item = byId.get(id);
          const label = item ? this.labelFor(item) : id;
          return `<span class="chip">${escapeHtml(label)}<button type="button" data-remove="${escapeHtml(id)}" aria-label="Remove">×</button></span>`;
        })
        .join("");

      chipsEl.querySelectorAll("button[data-remove]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.selected.delete(String(btn.dataset.remove));
          this.render();
        });
      });

      const q = input.value.trim().toLowerCase();
      const filtered = items.filter((it) => String(it.name).toLowerCase().includes(q));

      if (!filtered.length) {
        menu.innerHTML = `<div class="picker-empty">${state.guildId ? (items.length ? "No matches found" : "No options in this server") : "Select a server first"}</div>`;
      } else {
        menu.innerHTML = filtered
          .map((it) => {
            const id = String(it.id);
            const active = this.selected.has(id);
            const left = this.kind === "role"
              ? `<span class="role-dot" style="background:${hexColor(it.color)}"></span>@${escapeHtml(it.name)}`
              : `${channelPrefix(it.type)} ${escapeHtml(it.name)}`;
            return `<div class="picker-option ${active ? "selected" : ""}" data-id="${escapeHtml(id)}">
              <span>${left}</span><span>${active ? "✓" : ""}</span>
            </div>`;
          })
          .join("");

        menu.querySelectorAll(".picker-option").forEach((opt) => {
          opt.addEventListener("mousedown", (e) => {
            e.preventDefault();
            const id = String(opt.dataset.id);
            if (this.selected.has(id)) this.selected.delete(id);
            else this.selected.add(id);
            this.render();
          });
        });
      }

      menu.classList.toggle("hidden", !this.isOpen);
    },
  };

  box.addEventListener("click", () => {
    Object.values(state.pickers).forEach((p) => {
      if (p !== picker && p.isOpen) {
        p.isOpen = false;
        p.render();
      }
    });
    picker.isOpen = true;
    picker.render();
    input.focus();
  });

  input.addEventListener("input", () => {
    picker.isOpen = true;
    picker.render();
  });

  input.addEventListener("blur", () => {
    setTimeout(() => {
      picker.isOpen = false;
      picker.render();
    }, 140);
  });

  state.pickers[containerId] = picker;
  return picker;
}

createMultiPicker("pickerEnabledRoles", "role");
createMultiPicker("pickerDisabledRoles", "role");
createMultiPicker("pickerEnabledChannels", "channel");
createMultiPicker("pickerDisabledChannels", "channel");

/* ---------- Guilds / roles / channels ---------- */

// Loads the roles and channels of the selected server and tracks loading/error state.
async function fetchGuildDirectory() {
  if (!state.guildId) return;
  const requestedGuild = String(state.guildId);
  state.roleStatus = "loading";
  state.rolesError = "";
  state.channelStatus = "loading";
  state.channelsError = "";
  // Clear the previous server's lists so the Overview never shows stale numbers.
  state.channels = [];
  state.roles = [];
  renderOverview();
  try {
    const id = encodeURIComponent(requestedGuild);
    const [roles, channels] = await Promise.all([
      apiFetch(`/api/discord/guilds/${id}/roles`),
      apiFetch(`/api/discord/guilds/${id}/channels`),
    ]);
    // Ignore a late answer when the user already picked another server.
    if (String(state.guildId) !== requestedGuild) return;
    state.roles = Array.isArray(roles) ? roles : [];
    state.channels = Array.isArray(channels) ? channels : [];
    state.roleStatus = "ready";
    state.channelStatus = "ready";
  } catch (err) {
    if (String(state.guildId) !== requestedGuild) return;
    state.roles = [];
    state.channels = [];
    state.roleStatus = "error";
    state.rolesError = err.message || "Server fetch failed.";
    state.channelStatus = "error";
    state.channelsError = state.rolesError;
    notify(`Server fetch failed: ${err.message}`, true);
  }
  renderAutomod();
  Object.values(state.pickers).forEach((p) => p.render());
  renderSettings();
  renderOverview();
  renderLeveling();
  renderWelcome();
  renderApplications();
}

async function loadGuildRolesAndChannels() {
  if (!state.guildId) {
    state.roles = [];
    state.channels = [];
    state.roleStatus = "idle";
    state.rolesError = "";
    state.channelStatus = "idle";
    state.channelsError = "";
    state.members = null;
    state.membersGuildId = "";
    Object.values(state.pickers).forEach((p) => p.render());
    renderSettings();
    renderOverview();
    resetLevelingState();
    renderLeveling();
    resetWelcomeState();
    renderWelcome();
    resetApplicationsState();
    renderApplications();
    resetAutoReplyState();
    renderAutoReply();
    return;
  }
  await fetchGuildDirectory();
  await loadGuildSettings();
  await loadMembers();
  await loadAutomod();
  await loadLogs();
  await loadTickets();
  await loadLeveling();
  await loadWelcome();
  await loadApplications();
  await loadAutoReply();
}

// Real member count of the server picked in the sidebar. No saved or made-up number.
async function loadMembers() {
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!guildId || !state.guilds.some((g) => String(g.id) === guildId)) {
    state.members = null;
    state.membersGuildId = "";
    renderOverview();
    return;
  }
  state.members = null;
  state.membersGuildId = guildId;
  renderOverview();
  try {
    const data = await apiFetch(`/api/guilds/${encodeURIComponent(guildId)}/members/count`);
    if (String(state.guildId) !== guildId) return;
    const count = Number(data?.members);
    state.members = Number.isFinite(count) && count >= 0 ? count : null;
  } catch {
    if (String(state.guildId) !== guildId) return;
    state.members = null;
  }
  if (String(state.guildId) !== guildId) return;
  renderOverview();
}

/* ---------- General settings (auto role + language) ---------- */

async function loadGuildSettings() {
  if (!state.guildId) {
    state.settings = { auto_role_id: "", language: "en" };
    renderSettings();
    return;
  }
  try {
    const data = await apiFetch(`/api/guilds/${encodeURIComponent(String(state.guildId))}/settings`);
    state.settings = { auto_role_id: data.auto_role_id || "", language: data.language || "en" };
  } catch {
    state.settings = { auto_role_id: "", language: "en" };
  }
  applyDashboardLanguage(state.settings.language, { persist: true });
}

function renderSettings() {
  const select = $("autoRoleSelect");
  const readOnly = !state.me?.authenticated;
  const current = state.settings?.auto_role_id || "";
  const roles = state.roles || [];
  const hasCurrent = current && roles.some((r) => String(r.id) === String(current));
  select.innerHTML =
    `<option value="">${escapeHtml(dt("general.noAutoRole"))}</option>` +
    roles
      .map((r) => `<option value="${escapeHtml(String(r.id))}">@${escapeHtml(r.name)}</option>`)
      .join("") +
    (current && !hasCurrent ? `<option value="${escapeHtml(String(current))}">Role ${escapeHtml(String(current))}</option>` : "");
  select.value = current;
  select.disabled = readOnly || !state.guildId;
  $("saveAutoRoleBtn").disabled = readOnly || !state.guildId;
  const lang = state.settings?.language || "en";
  document.querySelectorAll("#languageGrid .lang-option").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lang === lang);
    btn.disabled = readOnly || !state.guildId;
  });
}

$("saveAutoRoleBtn").addEventListener("click", async () => {
  if (!state.me?.authenticated) {
    notify("Login with Discord to change settings.", true);
    return;
  }
  if (!state.guildId) {
    notify("Select a server first.", true);
    return;
  }
  const btn = $("saveAutoRoleBtn");
  btn.disabled = true;
  try {
    const autoRoleId = String($("autoRoleSelect").value || "");
    const saved = await apiFetch(`/api/guilds/${encodeURIComponent(String(state.guildId))}/settings`, {
      method: "PUT",
      body: JSON.stringify({ auto_role_id: autoRoleId }),
    });
    state.settings.auto_role_id = saved.auto_role_id || "";
    renderSettings();
    const msg = autoRoleId ? dt("general.savedRole") : dt("general.removedRole");
    pushRecent(msg);
    notify(msg);
  } catch (err) {
    notify(err.message, true);
  } finally {
    btn.disabled = !state.me?.authenticated || !state.guildId;
  }
});

document.querySelectorAll("#languageGrid .lang-option").forEach((btn) => {
  btn.addEventListener("click", async () => {
    if (!state.me?.authenticated) {
      notify("Login with Discord to change settings.", true);
      return;
    }
    if (!state.guildId) {
      notify("Select a server first.", true);
      return;
    }
    const language = btn.dataset.lang;
    try {
      const saved = await apiFetch(`/api/guilds/${encodeURIComponent(String(state.guildId))}/settings`, {
        method: "PUT",
        body: JSON.stringify({ language }),
      });
      state.settings.language = saved.language || language;
      applyDashboardLanguage(state.settings.language, { persist: true });
      renderSettings();
      pushRecent(`Language: ${btn.querySelector("b")?.textContent || language}`);
      notify(`${btn.querySelector("b")?.textContent || language}`);
    } catch (err) {
      notify(err.message, true);
    }
  });
});

async function loadMe() {
  try {
    state.me = await apiFetch("/api/me");
  } catch {
    state.me = null;
  }
  renderAccount();
  renderMyGuilds();
}

function renderAccount() {
  const me = state.me;
  const guest = $("accountGuest");
  const userBox = $("accountUser");
  $("syncCommandsBtn").disabled = !(me && me.authenticated && me.user);
  if (me?.inviteBase) {
    document.querySelectorAll("[data-add-bot]").forEach((a) => {
      a.href = me.inviteBase;
      a.target = "_blank";
      a.rel = "noopener";
    });
  }
  if (!me || !me.authenticated || !me.user) {
    guest.classList.remove("hidden");
    userBox.classList.add("hidden");
    renderSettings();
    return;
  }
  guest.classList.add("hidden");
  userBox.classList.remove("hidden");
  const u = me.user;
  $("accountName").textContent = u.globalName || u.username || "Discord user";
  $("accountRole").textContent = u.owner ? "Bot owner" : "Editor";
  try {
    $("accountAvatar").src = u.avatar
      ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64`
      : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(u.id) >> 22n) % 6n)}.png`;
  } catch {
    // ignore avatar errors
  }
}

function renderMyGuilds() {
  const el = $("myGuildsList");
  const me = state.me;
  if (!me) {
    el.innerHTML = `<div class="empty-state small">${escapeHtml(dt("guilds.loadError"))}</div>`;
    return;
  }
  if (!me.authenticated) {
    const addBtn = me.inviteBase
      ? `<a class="btn primary small" href="${escapeHtml(me.inviteBase)}" target="_blank" rel="noopener">${escapeHtml(dt("guilds.addBot"))}</a>`
      : "";
    el.innerHTML = `<div class="guild-item"><span class="guild-icon fallback">?</span><b>${escapeHtml(dt("guilds.loginPrompt"))}</b>${addBtn}</div>
      <div class="empty-state small">${escapeHtml(dt("guilds.loginHint"))}</div>`;
    return;
  }
  const manageable = me.guilds.filter((g) => g.manageable);
  if (!manageable.length) {
    el.innerHTML = `<div class="empty-state small">${escapeHtml(dt("guilds.noManage"))}</div>`;
    return;
  }
  el.innerHTML = manageable
    .map((g) => {
      const icon = g.icon
        ? `<img class="guild-icon" src="https://cdn.discordapp.com/icons/${escapeHtml(g.id)}/${escapeHtml(g.icon)}.png?size=64" alt="" />`
        : `<span class="guild-icon fallback">${escapeHtml(String(g.name || "?").slice(0, 1).toUpperCase())}</span>`;
      let action;
      if (g.botPresent) action = `<span class="badge ok">${escapeHtml(dt("guilds.botIn"))}</span>`;
      else if (g.inviteUrl) action = `<a class="btn primary small" href="${escapeHtml(g.inviteUrl)}" target="_blank" rel="noopener">${escapeHtml(dt("guilds.addBot"))}</a>`;
      else action = `<span class="badge">${escapeHtml(dt("guilds.needPerm"))}</span>`;
      return `<div class="guild-item">${icon}<b>${escapeHtml(g.name)}</b>${action}</div>`;
    })
    .join("");
}

function handleAuthRedirect() {
  const params = new URLSearchParams(window.location.search);
  const err = params.get("auth_error");
  const ok = params.get("login");
  if (!err && !ok) return;
  if (err) {
    const hint = document.querySelector("#accountGuest .hint");
    if (hint && err === "oauth_not_configured") {
      hint.textContent = "Discord login is off: add DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET on Wispbyte, then restart the server.";
    }
    const messages = {
      oauth_not_configured: "Discord login is not set up yet. Add DISCORD_CLIENT_SECRET (and DISCORD_CLIENT_ID if needed) on the host, then restart.",
      invalid_state: "Login expired. Try again.",
      access_denied: "Login was cancelled.",
      missing_code: "Login failed: missing code.",
    };
    notify(messages[err] || `Discord login failed (${err}).`, true);
  } else {
    notify("Logged in with Discord.");
  }
  const clean = new URL(window.location.href);
  clean.searchParams.delete("login");
  clean.searchParams.delete("auth_error");
  window.history.replaceState({}, "", `${clean.pathname}${clean.search}${clean.hash}`);
  decorateLoginLinks();
}

/* ---------- Dashboard language (en / ar / de) ---------- */

const DASH_LANGS = ["en", "ar", "de"];

const DASH_T = {
  en: {
    "brand.sub": "Control Panel",
    "nav.workspace": "Workspace",
    "nav.overview": "Overview",
    "nav.general": "General",
    "nav.automod": "Auto Mod",
    "nav.generalCommands": "General Commands",
    "nav.moderation": "Moderation",
    "nav.logs": "Discord Logs",
    "nav.tickets": "Tickets",
    "server.label": "Server",
    "server.loading": "Loading servers…",
    "server.login": "Login with Discord to manage",
    "server.none": "No servers found",
    "server.error": "Could not load servers",
    "account.login": "Login with Discord",
    "account.loginHint": "See your servers and add DevBot to them.",
    "account.logout": "Logout",
    "account.owner": "Bot owner",
    "account.editor": "Editor",
    "guest.backHome": "← Back to home",
    "status.connecting": "Connecting…",
    "status.online": "Bot is online",
    "status.offline": "Bot is offline",
    "live.online": "Bot online",
    "live.offline": "Bot offline",
    "live.unreachable": "Panel unreachable",
    "btn.refresh": "Refresh",
    "tab.overview.title": "Overview",
    "tab.overview.sub": "Monitor your bot and manage every command.",
    "tab.general.title": "General",
    "tab.general.sub": "Auto role and bot language for the selected server.",
    "tab.automod.title": "Auto Mod",
    "tab.automod.sub": "Protect the selected server with Discord AutoMod.",
    "tab.generalCmds.title": "General Commands",
    "tab.generalCmds.sub": "Enable, disable, and configure general commands.",
    "tab.modCmds.title": "Moderation Commands",
    "tab.modCmds.sub": "Protect your server with moderation tools.",
    "tab.logs.title": "Discord Logs",
    "tab.logs.sub": "Send server events to the channels you choose, each with its own color.",
    "tab.tickets.title": "Tickets",
    "tab.tickets.sub": "Support tickets: categories, permissions, panel and working hours.",
    "tickets.kicker": "Support desk",
    "tickets.intro": "Create ticket categories, choose who can manage them, publish a free panel in a channel, and let members open private ticket channels.",
    "tickets.loading": "Loading ticket settings…",
    "tickets.readOnly": "Read only",
    "tickets.catCount": "{n} categories",
    "tickets.openCount": "{n} open tickets",
    "tickets.loginNeeded": "Login with Discord to change ticket settings.",
    "tickets.pickServer": "Select a server first.",
    "tickets.panel.title": "Ticket panel",
    "tickets.panel.desc": "Post one free panel message in a channel. Members click a button or pick a category from the list to open a private ticket.",
    "tickets.panel.channel": "Panel channel",
    "tickets.panel.channelHint": "The bot posts the panel in this channel. It needs Send Messages and Embed Links there.",
    "tickets.panel.categories": "Categories on the panel",
    "tickets.panel.noCategories": "Add a ticket category first, then publish the panel.",
    "tickets.panel.message": "Panel message",
    "tickets.panel.messageHint": "Plain text, or the embed description when embeds are on.",
    "tickets.panel.useEmbed": "Use embed",
    "tickets.panel.useEmbedHint": "Send the panel as an embed using the color below.",
    "tickets.panel.color": "Panel embed color",
    "tickets.panel.publish": "Publish panel",
    "tickets.panel.republish": "Update panel",
    "tickets.panel.publishing": "Publishing…",
    "tickets.panel.published": "Published",
    "tickets.panel.notPublished": "Not published",
    "tickets.panel.saved": "Ticket panel published.",
    "tickets.panel.needChannel": "Select a channel for the ticket panel.",
    "tickets.panel.needCategories": "Pick at least one category for the panel.",
    "tickets.panel.chooseChannel": "Select a channel…",
    "tickets.settings.title": "Ticket settings",
    "tickets.settings.desc": "General ticket behavior for this server.",
    "tickets.settings.closeOnLeave": "Close tickets on leave",
    "tickets.settings.closeOnLeaveHint": "Close every open ticket of a member when they leave the server.",
    "tickets.settings.workingHours": "Working hours",
    "tickets.settings.workingHoursHint": "Block ticket creation outside these hours and tell members when tickets open again.",
    "tickets.settings.start": "Opens at",
    "tickets.settings.end": "Closes at",
    "tickets.settings.timezone": "Time zone",
    "tickets.settings.save": "Save settings",
    "tickets.settings.saving": "Saving…",
    "tickets.settings.saved": "Ticket settings saved.",
    "tickets.perms.title": "Permissions",
    "tickets.perms.desc": "Choose what ticket admins and ticket users can do. The bot checks these permissions on every button.",
    "tickets.perms.admin": "Admin permissions",
    "tickets.perms.adminHint": "Server owner, Administrator, or a category admin role.",
    "tickets.perms.user": "User permissions",
    "tickets.perms.userHint": "The ticket owner and members added to the ticket.",
    "tickets.perms.save": "Save permissions",
    "tickets.perms.saved": "Ticket permissions saved.",
    "tickets.act.claim": "Claim",
    "tickets.act.claimDesc": "Claim a ticket to show who is handling it.",
    "tickets.act.close": "Close",
    "tickets.act.closeDesc": "Save a .txt copy to the log channel, then delete the ticket channel.",
    "tickets.act.delete": "Delete",
    "tickets.act.deleteDesc": "Delete the ticket channel right away.",
    "tickets.act.add_users": "Add Users",
    "tickets.act.add_usersDesc": "Add more members to the ticket channel.",
    "tickets.act.copy": "Copy",
    "tickets.act.copyDesc": "Send a .txt copy of the ticket in the ticket channel.",
    "tickets.act.reminder": "Reminder",
    "tickets.act.reminderDesc": "Send a reminder to the ticket owner.",
    "tickets.cats.title": "Ticket categories",
    "tickets.cats.desc": "Each category has its own channel, log channel, admin roles, display type and embed settings.",
    "tickets.cats.add": "Add category",
    "tickets.cats.adding": "Adding…",
    "tickets.cats.empty": "No ticket categories yet. Add one to get started.",
    "tickets.cats.name": "Category name",
    "tickets.cats.channel": "Ticket category channel",
    "tickets.cats.channelHint": "New ticket channels are created inside this Discord category.",
    "tickets.cats.noChannel": "No category channel",
    "tickets.cats.chooseChannel": "Select a category…",
    "tickets.cats.log": "Log channel",
    "tickets.cats.logHint": "Ticket events (open, claim, add, close) go here. Optional.",
    "tickets.cats.noLog": "No log channel",
    "tickets.cats.display": "Panel display",
    "tickets.cats.displayButton": "Button",
    "tickets.cats.displaySelect": "Select menu",
    "tickets.cats.adminRoles": "Staff roles",
    "tickets.cats.adminRolesHint": "Members with these roles can see and manage tickets in this category. Pick one or more roles.",
    "tickets.cats.description": "Select menu description",
    "tickets.cats.descriptionHint": "Optional text under the select menu option (max 100 characters).",
    "tickets.cats.emoji": "Emoji",
    "tickets.cats.emojiHint": "A normal emoji, or a custom one like <:name:id>.",
    "tickets.cats.useEmbed": "Embed in the panel",
    "tickets.cats.useEmbedHint": "Use this category's color in the panel embed.",
    "tickets.cats.color": "Embed color",
    "tickets.cats.save": "Save category",
    "tickets.cats.saving": "Saving…",
    "tickets.cats.saved": "Category saved.",
    "tickets.cats.delete": "Delete",
    "tickets.cats.confirmDelete": "Delete this category? Existing ticket channels stay in Discord.",
    "tickets.cats.deleted": "Category deleted.",
    "tickets.cats.created": "Category added.",
    "tickets.cats.needName": "Category name is required.",
    "tickets.cats.newTitle": "New category",
    "tickets.cats.newName": "Name for the new category",
    "tickets.loadError": "Could not load ticket settings: {msg}",
    "tickets.summary.categories": "Categories",
    "tickets.summary.open": "Open tickets",
    "tickets.summary.panel": "Panel",
    "tickets.summary.schedule": "Working hours",
    "tickets.schedule.always": "Always open",
    "tickets.schedule.open": "Open now",
    "tickets.schedule.closed": "Closed now",
    "tickets.schedule.opensAt": "Opens {time}",
    "tickets.jump.panel": "Panel",
    "tickets.jump.cats": "Categories",
    "tickets.jump.perms": "Permissions",
    "tickets.jump.settings": "Settings",
    "tickets.sub.details": "Category details",
    "tickets.sub.channels": "Channels",
    "tickets.sub.staff": "Staff and panel look",
    "tickets.roles.loading": "Loading server roles…",
    "tickets.roles.error": "Could not load server roles: {msg}",
    "tickets.roles.retry": "Reload",
    "tickets.roles.empty": "No roles in this server yet. Create a role in Discord, then reload.",
    "tickets.roles.choose": "Choose staff roles",
    "tickets.roles.search": "Search roles…",
    "tickets.roles.count": "{n} selected",
    "tickets.roles.none": "No staff roles selected",
    "tickets.roles.removed": "@Removed role ({id})",
    "tickets.roles.noMatch": "No roles match your search.",
    "tickets.cats.search": "Search categories…",
    "tickets.cats.filterAll": "All ({n})",
    "tickets.cats.filterButton": "Buttons ({n})",
    "tickets.cats.filterSelect": "Select menu ({n})",
    "tickets.cats.filterIssues": "Needs setup ({n})",
    "tickets.cats.filterEmpty": "No categories match this search or filter.",
    "tickets.cats.channelMissing": "Category channel missing",
    "tickets.cats.issueNoChannel": "No category channel",
    "tickets.cats.staffCount": "{n} staff roles",
    "tickets.cats.noStaff": "No staff roles",
    "tickets.cats.unsaved": "Unsaved changes",
    "tickets.cats.moveUp": "Move up",
    "tickets.cats.moveDown": "Move down",
    "tickets.cats.reordering": "Saving order…",
    "tickets.cats.reordered": "Category order saved.",
    "stat.botStatus": "Bot status",
    "stat.latency": "Latency",
    "stat.latencySub": "WebSocket ping",
    "stat.language": "Language",
    "stat.languageSub": "Bot language",
    "stat.commands": "Commands",
    "stat.commandsSub": "Enabled / total",
    "stat.members": "Members",
    "stat.membersSub": "Selected server",
    "stat.disabledSub": "{n} disabled",
    "stat.notLoaded": "Not loaded",
    "stat.notConnected": "Not connected",
    "stat.online": "Online",
    "stat.offline": "Offline",
    "overview.quick": "Quick actions",
    "quick.general": "General settings",
    "quick.generalSub": "Auto role and bot language for this server.",
    "quick.generalCmds": "General commands",
    "quick.generalCmdsSub": "Ping, user info, banners and server info.",
    "quick.modCmds": "Moderation commands",
    "quick.modCmdsSub": "Ban, kick, timeout, warnings, channels and voice.",
    "quick.automod": "Auto Mod",
    "quick.automodSub": "Bad words, spam, links, mentions, caps and invites.",
    "quick.logs": "Discord Logs",
    "quick.logsSub": "Send server events to log channels.",
    "quick.tickets": "Tickets",
    "quick.ticketsSub": "Support categories, panel, permissions and working hours.",
    "overview.glance": "Server at a glance",
    "glance.autorole": "Auto role",
    "glance.language": "Bot language",
    "glance.automod": "Auto Mod",
    "glance.logs": "Discord Logs",
    "glance.tickets": "Tickets",
    "glance.commands": "Commands",
    "glance.on": "On",
    "glance.off": "Off",
    "nav.welcome": "Welcome",
    "tab.welcome.title": "Welcome",
    "tab.welcome.sub": "Welcome new members with a message, an image, or both.",
    "quick.welcome": "Welcome",
    "quick.welcomeSub": "Welcome channel, text, image and member mention.",
    "glance.welcome": "Welcome",
    "welcome.kicker": "New members",
    "welcome.intro": "Welcome every new member with a text message, a welcome image, or both. Free for every server.",
    "welcome.loading": "Loading welcome settings…",
    "welcome.on": "On",
    "welcome.off": "Off",
    "welcome.modeBoth": "Text + image",
    "welcome.modeText": "Text only",
    "welcome.modeImage": "Image only",
    "welcome.readOnly": "Login to change settings",
    "welcome.needServer": "Select a server to manage welcome messages.",
    "welcome.loadError": "Could not load welcome settings: {msg}",
    "welcome.retry": "Try again",
    "welcome.enabled": "Welcome system",
    "welcome.enabledDesc": "Send a welcome when a member joins this server.",
    "welcome.channel": "Welcome channel",
    "welcome.chooseChannel": "Choose a channel…",
    "welcome.missingChannel": "Removed channel ({id})",
    "welcome.noChannels": "No text channels in this server yet.",
    "welcome.statusSection": "Welcome system",
    "welcome.textSection": "Text message",
    "welcome.messageEnabled": "Send a text message",
    "welcome.messageEnabledDesc": "Post a welcome message in the welcome channel.",
    "welcome.messageLabel": "Message",
    "welcome.messageHint": "Variables: {user} name, {username} handle, {mention} member mention, {server}, {count} members, {id}.",
    "welcome.mention": "Mention the new member",
    "welcome.mentionDesc": "Turn this on to ping the member. When it is off, {mention} shows a plain @name and does not notify.",
    "welcome.mentionOffNote": "Turn on the text message to use the mention option.",
    "welcome.imageSection": "Welcome image",
    "welcome.imageEnabled": "Send a welcome image",
    "welcome.imageEnabledDesc": "Create a card with the member's avatar.",
    "welcome.showUsername": "Show the username on the image",
    "welcome.showUsernameDesc": "When it is off, the image shows the server name instead of the member's name.",
    "welcome.imageTitle": "Image title",
    "welcome.imageTitleHint": "Small heading at the top of the card.",
    "welcome.imageColor": "Accent color",
    "welcome.imageFallback": "If the avatar or name is missing, a default avatar is used.",
    "welcome.bgSection": "Background image",
    "welcome.bgHint": "Use the default card background or upload your own image. PNG, JPG or WebP, up to 5 MB. The default stays available.",
    "welcome.bgDefault": "Default background",
    "welcome.bgCustom": "Custom image",
    "welcome.bgRestore": "Restore default",
    "welcome.bgUpload": "Upload image",
    "welcome.bgReplace": "Replace image",
    "welcome.bgUploading": "Uploading image…",
    "welcome.bgUploaded": "Background image saved.",
    "welcome.bgUploadError": "Upload failed: {msg}",
    "welcome.bgTypeError": "Choose a PNG, JPG or WebP image.",
    "welcome.bgSizeError": "Image is too large. Use an image up to 5 MB.",
    "welcome.bgPreviewLabel": "Custom background preview",
    "welcome.bgNone": "No custom background uploaded yet. Upload an image to use it.",
    "welcome.save": "Save welcome settings",
    "welcome.saving": "Saving…",
    "welcome.saved": "Welcome settings saved.",
    "welcome.saveError": "Could not save: {msg}",
    "welcome.previewTitle": "Preview",
    "welcome.previewDesc": "Sample member with the current form values. Nothing is saved until you press Save.",
    "welcome.previewTextLabel": "Text message",
    "welcome.previewImageLabel": "Welcome image",
    "welcome.previewTextOff": "Text message is off. Only the image will be sent.",
    "welcome.previewImageOff": "Welcome image is off. Only the text message will be sent.",
    "welcome.previewLoading": "Creating preview…",
    "welcome.previewError": "Could not create the preview: {msg}",
    "welcome.previewRefresh": "Refresh preview",
    "welcome.previewEmpty": "Enable a text message or a welcome image before saving.",
    "nav.leveling": "Leveling",
    "tab.leveling.title": "Leveling",
    "tab.leveling.sub": "XP, levels, level-up messages and reward roles.",
    "quick.leveling": "Leveling",
    "quick.levelingSub": "XP, levels, level-up messages and reward roles.",
    "glance.leveling": "Leveling",
    "leveling.kicker": "Member progress",
    "leveling.intro": "Give XP for member messages, set level-up messages and reward roles. Free for every server.",
    "leveling.loading": "Loading leveling settings…",
    "leveling.on": "On",
    "leveling.off": "Off",
    "leveling.rewardsBadge": "{n} reward role(s)",
    "leveling.readOnly": "Login to change settings",
    "leveling.needServer": "Select a server to manage leveling.",
    "leveling.loadError": "Could not load leveling settings: {msg}",
    "leveling.retry": "Try again",
    "leveling.enabled": "Leveling system",
    "leveling.enabledDesc": "Give XP for messages and show levels, /rank and /leaderboard.",
    "leveling.xpSection": "XP rules",
    "leveling.xpMin": "Minimum XP per message",
    "leveling.xpMax": "Maximum XP per message",
    "leveling.cooldown": "Cooldown (seconds)",
    "leveling.cooldownHint": "0 = no wait between messages",
    "leveling.antiSpam": "Spam protection",
    "leveling.antiSpamDesc": "Members who send too many messages in a short time get no XP for that burst.",
    "leveling.spamWindow": "Spam window (seconds)",
    "leveling.spamMax": "Max messages in window",
    "leveling.levelupSection": "Level-up message",
    "leveling.levelupEnabled": "Send a level-up message",
    "leveling.levelupEnabledDesc": "Post a message when a member reaches a new level.",
    "leveling.levelupChannel": "Channel",
    "leveling.sameChannel": "Same channel as the message",
    "leveling.levelupMessage": "Message",
    "leveling.levelupMessageHint": "Variables: {user} mention, {username}, {level}, {server}, {xp}.",
    "leveling.exemptSection": "Exemptions",
    "leveling.exemptChannels": "Channels with no XP",
    "leveling.exemptRoles": "Roles with no XP",
    "leveling.noChannels": "No text channels in this server yet.",
    "leveling.noRoles": "No roles in this server yet.",
    "leveling.missingChannel": "Removed channel ({id})",
    "leveling.missingRole": "Removed role ({id})",
    "leveling.rewardsSection": "Level rewards",
    "leveling.rewardsDesc": "Give a role when a member reaches a certain level. The bot role must be above it.",
    "leveling.rewardLevel": "Level",
    "leveling.rewardRole": "Role",
    "leveling.addReward": "Add reward",
    "leveling.noRewards": "No reward roles yet.",
    "leveling.remove": "Remove",
    "leveling.save": "Save leveling settings",
    "leveling.saving": "Saving…",
    "leveling.saved": "Leveling settings saved.",
    "leveling.saveError": "Could not save: {msg}",
    "leveling.errorRewardRole": "Choose a role for every level reward.",
    "leveling.errorRewardLevel": "Reward level must be between 1 and 1000.",
    "leveling.errorRewardDup": "Each level can have only one reward role.",
    "leveling.errorNumbers": "Check the numbers: XP max must be at least XP min.",
    "leveling.boardTitle": "Leaderboard",
    "leveling.boardDesc": "Top members by XP. Progress is saved for this server and survives bot restarts.",
    "leveling.boardRefresh": "Refresh",
    "leveling.boardLoading": "Loading leaderboard…",
    "leveling.boardError": "Could not load leaderboard: {msg}",
    "leveling.boardEmpty": "No XP yet. Members earn XP when they send messages.",
    "leveling.boardMembers": "Members with XP: {n}",
    "leveling.colRank": "Rank",
    "leveling.colMember": "Member",
    "leveling.colLevel": "Level",
    "leveling.colXp": "XP",
    "leveling.colMessages": "Messages",
    "leveling.member": "User {id}",
    "leveling.xpValue": "{xp} XP",
    "leveling.levelValue": "Lv {level}",
    "leveling.messagesValue": "{n} messages",
    "glance.none": "Not set",
    "glance.automodN": "{n} of {t} on",
    "glance.logsN": "{n} events on",
    "glance.ticketsN": "{n} open · {c} categories",
    "glance.commandsN": "{n} of {t} on",
    "overview.recent": "Recently changed",
    "recent.empty": "No changes yet in this session.",
    "guilds.title": "Your Discord servers",
    "guilds.sync": "Sync slash commands",
    "guilds.loading": "Loading…",
    "guilds.loadError": "Could not load your Discord account.",
    "guilds.loginPrompt": "Login with Discord to see your servers",
    "guilds.loginHint": "You can add DevBot to a server with Discord OAuth2 without login. Login to change settings.",
    "guilds.noManage": "You do not have Administrator or Manage Server permission in any server.",
    "guilds.botIn": "Bot is in",
    "guilds.addBot": "Add DevBot",
    "guilds.needPerm": "Need Manage Server",
    "general.autoRole": "Auto role",
    "general.newMembers": "New members",
    "general.autoRoleDesc": "Give this role to every member who joins the selected server.",
    "general.role": "Role",
    "general.noAutoRole": "No auto role",
    "general.autoRoleHint": "The bot needs the Manage Roles permission. Put the bot role above the selected role.",
    "general.saveAutoRole": "Save auto role",
    "general.language": "Bot language",
    "general.languages3": "3 languages",
    "general.languageDesc": "Choose the language for the bot and the dashboard in the selected server.",
    "general.langHint": "The change applies right away to bot replies and to this dashboard.",
    "general.savedRole": "Auto role saved.",
    "general.removedRole": "Auto role removed.",
    "lang.enSub": "English",
    "lang.arSub": "Arabic",
    "lang.deSub": "German",
    "cmds.searchGeneral": "Search commands…",
    "cmds.searchMod": "Search moderation commands…",
    "cmds.noMatch": "No commands match your filter.",
    "cmds.noCommands": "No commands loaded.",
    "cmds.loginLoad": "Login with Discord to load commands.",
    "filter.all": "All",
    "filter.enabled": "Enabled",
    "filter.disabled": "Disabled",
    "filter.admin": "Admin only",
    "msg.loginNeeded": "Login with Discord to change settings.",
    "msg.pickServer": "Select a server first.",
    "am.intro": "Discord AutoMod protects this server even when the bot is offline. Turn a filter on, then open it to change its settings.",
    "am.loading": "Loading…",
    "am.activeN": "{n} active",
    "am.selectServer": "Select a server first.",
    "am.loginNeeded": "Login with Discord to manage AutoMod rules.",
    "am.loginToChange": "Login with Discord to change settings.",
    "am.toggleTitle": "Enable / disable filter",
    "am.expand": "Open settings",
    "am.badwords.name": "Bad Words Detection",
    "am.badwords.desc": "Detect and handle messages containing specific bad words or phrases",
    "am.spam.name": "Spam Detection",
    "am.spam.desc": "Identify and handle spam messages based on frequency and content",
    "am.links.name": "Link Filtering",
    "am.links.desc": "Filter and manage messages containing links, with options for allowed domains",
    "am.mentions.name": "Mention Spam",
    "am.mentions.desc": "Detect and handle messages that excessively mention other users",
    "am.caps.name": "Mass Caps Detection",
    "am.caps.desc": "Identify and manage messages that contain an excessive amount of capital letters",
    "am.invites.name": "Discord Invites Filtering",
    "am.invites.desc": "Identify and manage messages that contain Discord server invite links",
    "am.keywords": "Blocked keywords",
    "am.addKeyword": "Add a word, then press Enter",
    "am.allowed": "Allowed words",
    "am.links.allow": "Allowed domains",
    "am.addDomain": "Add a domain, then press Enter",
    "am.exemptChannels": "Exempt channels",
    "am.exemptRoles": "Exempt roles",
    "am.exemptChannelsHint": "Rules ignore messages in these channels.",
    "am.exemptRolesHint": "Rules ignore members with these roles.",
    "am.chooseChannels": "Choose channels",
    "am.chooseRoles": "Choose roles",
    "am.searchChannels": "Search channels…",
    "am.searchRoles": "Search roles…",
    "am.pickedN": "{n} selected",
    "am.noExemptChannels": "No exempt channels.",
    "am.noExemptRoles": "No exempt roles.",
    "am.channelGone": "Deleted channel ({id})",
    "am.roleGone": "Deleted role ({id})",
    "am.noMatch": "No matches.",
    "am.noChannels": "No text channels found in this server.",
    "am.noRoles": "No roles found in this server.",
    "am.dirLoading": "Loading server channels and roles…",
    "am.dirError": "Could not load server data: {msg}",
    "am.retry": "Try again",
    "am.saving": "Saving…",
    "am.saveOk": "Saved.",
    "am.saveFailed": "Save failed.",
    "am.loadError": "Could not load AutoMod rules: {msg}",
    "am.actions": "Actions",
    "am.block": "Block Message",
    "am.alert": "Send Alert to Channel",
    "am.logChannel": "Log channel",
    "am.noAlert": "No alert channel",
    "am.timeout": "Timeout Member",
    "am.timeoutDuration": "Timeout duration",
    "am.minutes": "minutes (0 = off)",
    "am.limit": "Mention limit",
    "am.raid": "Block mention raids",
    "am.spamNote": "Discord blocks fast repeated messages automatically. Discord does not allow a timeout on spam rules, so DevBot applies the timeout below. Set it to 0 to turn it off.",
    "am.spamMax": "Max messages in window",
    "am.spamWindow": "Time window (seconds)",
    "am.saved": "saved",
    "am.enabled": "enabled",
    "am.disabled": "disabled",
    "am.err.keywords": "Add at least one keyword first.",
    "am.err.mention": "Mention limit must be from 1 to 75.",
    "am.other": "Other rules in this server",
    "am.delete": "Delete",
    "am.deleteConfirm": "Delete this AutoMod rule?",
    "am.deleted": "Rule deleted.",
    "logs.kicker": "Event stream",
    "logs.intro": "Turn on the events you want to track. Pick a channel and a color for each one, then save.",
    "logs.search": "Search log events…",
    "logs.loading": "Loading log settings…",
    "logs.saved": "saved",
    "logs.save": "Save",
    "logs.saving": "Saving…",
    "logs.unsaved": "Unsaved changes",
    "logs.activeN": "{n} active",
    "logs.channelN": "{n} channel(s)",
    "logs.channel": "Channel",
    "logs.noChannel": "No channel selected",
    "logs.color": "Hex color",
    "logs.pickColor": "Pick a color",
    "logs.badColor": "Enter a hex color like #5865F2.",
    "logs.selectServer": "Select a server first.",
    "logs.loginNeeded": "Login with Discord to change log settings.",
    "logs.readOnlyShort": "Read only",
    "logs.empty": "No log events match your filter.",
    "logs.group.members": "Members",
    "logs.group.roles": "Roles & Server",
    "logs.group.messages": "Messages",
    "logs.group.channels": "Channels & Threads",
    "logs.group.voice": "Voice",
    "logs.member_banned.name": "Member Banned",
    "logs.member_banned.desc": "A member is banned from the server",
    "logs.member_timeout.name": "Member Timeout",
    "logs.member_timeout.desc": "A member is timed out or released",
    "logs.member_kicked.name": "Member Kicked",
    "logs.member_kicked.desc": "A member is kicked from the server",
    "logs.member_unbanned.name": "Member Unbanned",
    "logs.member_unbanned.desc": "A banned member is unbanned",
    "logs.member_joined.name": "Member Joined",
    "logs.member_joined.desc": "A new member joins the server",
    "logs.member_left.name": "Member Left",
    "logs.member_left.desc": "A member leaves the server",
    "logs.nickname_changed.name": "Nickname Changed",
    "logs.nickname_changed.desc": "A member nickname changes",
    "logs.role_given.name": "Role Given",
    "logs.role_given.desc": "Roles are added to a member",
    "logs.role_removed.name": "Role Removed",
    "logs.role_removed.desc": "Roles are removed from a member",
    "logs.role_created.name": "Role Created",
    "logs.role_created.desc": "A new role is created",
    "logs.role_updated.name": "Role Updated",
    "logs.role_updated.desc": "A role name, color or permission changes",
    "logs.role_deleted.name": "Role Deleted",
    "logs.role_deleted.desc": "A role is deleted",
    "logs.server_updated.name": "Server Updated",
    "logs.server_updated.desc": "Server name, icon or settings change",
    "logs.emojis_updated.name": "Emojis Updated",
    "logs.emojis_updated.desc": "An emoji is added, renamed or deleted",
    "logs.stickers_updated.name": "Stickers Updated",
    "logs.stickers_updated.desc": "A sticker is added, changed or deleted",
    "logs.server_invites.name": "Server Invites",
    "logs.server_invites.desc": "A server invite is created or deleted",
    "logs.message_deleted.name": "Message Deleted",
    "logs.message_deleted.desc": "A single message is deleted",
    "logs.messages_deleted.name": "Messages Deleted",
    "logs.messages_deleted.desc": "Messages are deleted in bulk",
    "logs.message_edited.name": "Message Edited",
    "logs.message_edited.desc": "A message is edited",
    "logs.channel_created.name": "Channel Created",
    "logs.channel_created.desc": "A channel is created",
    "logs.channel_updated.name": "Channel Updated",
    "logs.channel_updated.desc": "A channel name or setting changes",
    "logs.channel_deleted.name": "Channel Deleted",
    "logs.channel_deleted.desc": "A channel is deleted",
    "logs.thread_created.name": "Thread Created",
    "logs.thread_created.desc": "A thread is created",
    "logs.thread_updated.name": "Thread Updated",
    "logs.thread_updated.desc": "A thread is renamed, locked or archived",
    "logs.thread_deleted.name": "Thread Deleted",
    "logs.thread_deleted.desc": "A thread is deleted",
    "logs.channel_permissions.name": "Channel Permissions",
    "logs.channel_permissions.desc": "Channel permission overwrites change",
    "logs.voice_joined.name": "Voice Joined",
    "logs.voice_joined.desc": "A member joins a voice channel",
    "logs.voice_left.name": "Voice Left",
    "logs.voice_left.desc": "A member leaves a voice channel",
    "logs.voice_move.name": "Voice Move",
    "logs.voice_move.desc": "A moderator moves a member to another channel",
    "logs.voice_disconnect.name": "Voice Disconnect",
    "logs.voice_disconnect.desc": "A moderator disconnects a member",
    "logs.voice_switched.name": "Voice Switched",
    "logs.voice_switched.desc": "A member switches voice channels",
    "logs.voice_state.name": "Voice State",
    "logs.voice_state.desc": "Mute, deafen or stream state changes",
    "nav.applications": "Applications",
    "tab.applications.title": "Staff Applications",
    "tab.applications.sub": "Build the form, publish a panel and review staff requests.",
    "quick.applications": "Staff Applications",
    "quick.applicationsSub": "Form questions, panel, review channel and role rewards.",
    "glance.applications": "Applications",
    "applications.kicker": "Staff team",
    "applications.intro": "Build the application form, publish a panel, review requests in a channel and give roles on accept or reject. Free for every server.",
    "applications.loading": "Loading application settings…",
    "applications.readOnly": "Read only",
    "applications.needServer": "Select a server to manage applications.",
    "applications.loadError": "Could not load application settings: {msg}",
    "applications.retry": "Try again",
    "applications.loginNeeded": "Login with Discord to change application settings.",
    "applications.pickServer": "Select a server first.",
    "applications.badgeQuestions": "{n} questions",
    "applications.badgePending": "{n} pending",
    "applications.panel.title": "Application panel",
    "applications.panel.desc": "Choose a channel and publish a panel. The button opens the current form step by step in Discord.",
    "applications.panel.channel": "Panel channel",
    "applications.panel.chooseChannel": "Choose a channel",
    "applications.panel.channelHint": "The bot needs Send Messages and Embed Links in this channel.",
    "applications.panel.panelTitle": "Panel title",
    "applications.panel.panelDescription": "Panel description",
    "applications.panel.buttonLabel": "Button text",
    "applications.panel.color": "Panel color",
    "applications.panel.published": "Published",
    "applications.panel.notPublished": "Not published",
    "applications.panel.publish": "Publish panel",
    "applications.panel.republish": "Publish again",
    "applications.panel.publishing": "Publishing…",
    "applications.panel.publishedMsg": "Application panel published.",
    "applications.panel.needChannel": "Choose a channel for the panel.",
    "applications.panel.needQuestions": "Add at least one question before publishing.",
    "applications.panel.needReview": "Choose a review channel first.",
    "applications.review.title": "Review and decisions",
    "applications.review.desc": "Requests go to the review channel. Reviewer roles, the owner and Administrators can accept or reject them there.",
    "applications.review.channel": "Review channel",
    "applications.review.chooseChannel": "Choose a review channel",
    "applications.review.channelHint": "New applications and their answers are sent here.",
    "applications.review.reviewerRoles": "Reviewer roles",
    "applications.review.reviewerRolesHint": "Members with these roles can review requests and accept or reject them.",
    "applications.review.acceptRoles": "Roles on accept",
    "applications.review.acceptRolesHint": "Added to the applicant when the request is accepted. Pick one or more roles.",
    "applications.review.rejectRoles": "Roles on reject",
    "applications.review.rejectRolesHint": "Added to the applicant when the request is rejected. Pick one or more roles.",
    "applications.review.acceptMessage": "Accept message (direct message)",
    "applications.review.acceptMessageHint": "Sent to the applicant after acceptance.",
    "applications.review.rejectMessage": "Reject message (direct message)",
    "applications.review.rejectMessageHint": "Sent to the applicant after rejection.",
    "applications.review.variablesHint": "Variables: {user}, {username}, {server}, {decision}, {application}, {reviewer}.",
    "applications.review.rolesEmpty": "No roles loaded for this server.",
    "applications.review.roleMissing": "Deleted role ({id})",
    "applications.review.save": "Save review settings",
    "applications.review.saving": "Saving…",
    "applications.review.saved": "Application settings saved.",
    "applications.q.title": "Form questions",
    "applications.q.desc": "Add any number of questions and write long questions freely. Answers accept up to 4000 characters, the most Discord allows. Discord shows 5 questions per form step, so longer forms open in steps.",
    "applications.q.label": "Question",
    "applications.q.labelPh": "Write the question (up to 2000 characters)",
    "applications.q.help": "Help text",
    "applications.q.helpPh": "Optional hint under the question (up to 100 characters)",

    "applications.q.required": "Required",
    "applications.q.optional": "Optional",
    "applications.q.add": "Add question",
    "applications.q.adding": "Adding…",
    "applications.q.save": "Save question",
    "applications.q.saved": "Question saved.",
    "applications.q.deleted": "Question deleted.",
    "applications.q.delete": "Delete",
    "applications.q.confirmDelete": "Delete this question? Saved applications keep their answers.",
    "applications.q.needLabel": "Question text is required.",
    "applications.q.moveUp": "Move up",
    "applications.q.moveDown": "Move down",
    "applications.q.reordered": "Question order saved.",
    "applications.q.empty": "No questions yet. Add the first question above.",
    "applications.q.limitNote": "Discord shows only the first 45 characters of a question inside the form, and up to 100 characters of help text. The full question shows in the review channel and here.",
    "applications.list.title": "Submitted applications",
    "applications.list.desc": "Saved requests for this server. Accept or reject them in the review channel in Discord.",
    "applications.list.empty": "No applications yet.",
    "applications.list.submitted": "Submitted",
    "applications.list.reviewer": "Reviewed by",
    "applications.list.rolesApplied": "{n} role(s) applied",
    "applications.list.roleError": "Role error",
    "applications.list.dmSent": "Result sent by direct message",
    "applications.list.dmFailed": "Direct message failed",
    "applications.list.dmNone": "No direct message",
    "applications.list.answers": "Answers",
    "applications.list.noAnswers": "No answers saved.",
    "applications.list.unreviewed": "Not reviewed yet",
    "nav.autoReply": "Auto Reply",
    "tab.autoReply.title": "Auto Reply",
    "tab.autoReply.sub": "Answer matching messages automatically with your own rules.",
    "quick.autoReply": "Auto Reply",
    "quick.autoReplySub": "Automatic answers for keywords, with text or embed replies.",
    "glance.autoReply": "Auto Reply",
    "glance.autoReplyN": "{n}/{t} active",
    "autoReply.kicker": "Automatic answers",
    "autoReply.intro": "Write rules that answer member messages for you. Choose how messages match, what DevBot replies, where it works and how often. Free for every server.",
    "autoReply.loading": "Loading auto reply rules…",
    "autoReply.readOnly": "Login to change settings",
    "autoReply.needServer": "Select a server to manage auto reply rules.",
    "autoReply.loadError": "Could not load auto reply rules: {msg}",
    "autoReply.retry": "Try again",
    "autoReply.pickServer": "Select a server first.",
    "autoReply.badge": "{n} rule(s)",
    "autoReply.addRule": "Add rule",
    "autoReply.searchPh": "Search rules, triggers or replies…",
    "autoReply.empty": "No auto reply rules yet. Add the first rule to get started.",
    "autoReply.emptyFiltered": "No rules match this search or filter.",
    "autoReply.saved": "Auto reply rule saved.",
    "autoReply.deleted": "Auto reply rule deleted.",
    "autoReply.enabled": "Rule \"{name}\" is on.",
    "autoReply.disabled": "Rule \"{name}\" is off.",
    "autoReply.confirmDelete": "Delete the rule \"{name}\"? This cannot be undone.",
    "autoReply.saveFailed": "Could not save the rule. Try again.",
    "autoReply.variablesHint": "Variables: {vars}",
    "autoReply.embedTitle": "Embed title",
    "autoReply.embedTitlePh": "Optional short title",
    "autoReply.embedDesc": "Embed description",
    "autoReply.embedColor": "Embed color",
    "autoReply.textLabel": "Reply text",
    "autoReply.textPh": "Type the reply text…",
    "autoReply.replyN": "Reply {n}",
    "autoReply.addResponse": "+ Add reply",
    "autoReply.removeResponse": "Remove",
    "autoReply.typeText": "Text",
    "autoReply.typeEmbed": "Embed",
    "autoReply.match.exact": "Exact message",
    "autoReply.match.contains": "Message contains",
    "autoReply.match.starts_with": "Message starts with",
    "autoReply.mode.fixed": "First reply only",
    "autoReply.mode.random": "Random reply",
    "autoReply.scope.all": "All",
    "autoReply.scope.only": "Only these",
    "autoReply.scope.exclude": "All except these",
    "autoReply.scope.onlyN": "Only {n} selected",
    "autoReply.scope.exceptN": "Except {n}",
    "autoReply.cooldownScope.rule": "The whole server",
    "autoReply.cooldownScope.user": "Each member separately",
    "autoReply.missingItem": "Removed ({id})",
    "autoReply.noneLoaded": "No items loaded yet",
    "autoReply.editor.titleNew": "New rule",
    "autoReply.editor.titleEdit": "Edit rule",
    "autoReply.editor.badgeNew": "New",
    "autoReply.editor.badgeEdit": "Editing",
    "autoReply.editor.name": "Rule name",
    "autoReply.editor.namePh": "Example: Greeting",
    "autoReply.editor.nameHint": "Optional. Helps you find the rule in the list.",
    "autoReply.editor.enabled": "Rule is on",
    "autoReply.editor.enabledDesc": "Turn it off to keep the rule without sending replies.",
    "autoReply.editor.match": "Match type",
    "autoReply.editor.matchHint": "How DevBot compares a message with the triggers below.",
    "autoReply.editor.ignoreCase": "Ignore upper and lower case",
    "autoReply.editor.ignoreCaseDesc": "When on, Hello and hello match the same trigger.",
    "autoReply.editor.triggers": "Triggers",
    "autoReply.editor.triggersPh": "One trigger per line",
    "autoReply.editor.triggersHint": "One trigger per line, up to 10. The rule answers when any trigger matches.",
    "autoReply.editor.responseMode": "Reply choice",
    "autoReply.editor.responseModeHint": "Send the first reply every time, or pick one reply at random.",
    "autoReply.editor.responses": "Replies",
    "autoReply.editor.noResponses": "No replies yet. Add one below.",
    "autoReply.editor.cooldown": "Cooldown (seconds)",
    "autoReply.editor.cooldownHint": "0 means no cooldown. Members must wait this long before the rule answers again.",
    "autoReply.editor.cooldownScope": "Cooldown applies to",
    "autoReply.editor.cooldownScopeHint": "The whole server shares the wait, or each member waits separately.",
    "autoReply.editor.stopAfterMatch": "One reply per message",
    "autoReply.editor.stopAfterMatchDesc": "When on, DevBot stops after this rule matches and skips other matching rules.",
    "autoReply.editor.ignoreBots": "Ignore bot messages",
    "autoReply.editor.ignoreBotsDesc": "When on, messages from bots never trigger this rule.",
    "autoReply.editor.ignoreWebhooks": "Ignore webhook messages",
    "autoReply.editor.ignoreWebhooksDesc": "When on, messages sent by webhooks never trigger this rule.",
    "autoReply.editor.channels": "Channels",
    "autoReply.editor.channelsHint": "All channels, only the chosen channels, or all except them. Hold Ctrl to pick more than one.",
    "autoReply.editor.roles": "Roles",
    "autoReply.editor.rolesHint": "All members, only members with a chosen role, or members without them. Hold Ctrl to pick more than one.",
    "autoReply.editor.save": "Save rule",
    "autoReply.editor.cancel": "Cancel",
    "autoReply.editor.saving": "Saving…",
    "autoReply.card.on": "On",
    "autoReply.card.off": "Off",
    "autoReply.card.replies": "{n} replies",
    "autoReply.card.edit": "Edit",
    "autoReply.card.enable": "Enable",
    "autoReply.card.disable": "Disable",
    "autoReply.card.delete": "Delete",
    "autoReply.card.cooldownRule": "Cooldown: {n}s for everyone",
    "autoReply.card.cooldownUser": "Cooldown: {n}s per member",
    "autoReply.card.noCooldown": "No cooldown",
    "autoReply.card.ignoreCase": "Ignores case",
    "autoReply.card.caseSensitive": "Case sensitive",
    "autoReply.card.botsOn": "Bots can also trigger this rule.",
    "autoReply.error.noTriggers": "Add at least one trigger.",
    "autoReply.error.noResponses": "Add at least one reply.",
    "autoReply.error.emptyResponse": "Fill in the reply text, or the embed title or description.",
    "autoReply.intent.title": "Message Content intent is off",
    "autoReply.intent.desc": "DevBot cannot read message text without the Message Content intent. Rules are saved, but they will not answer.",
    "autoReply.intent.step1": "Open the Discord Developer Portal and pick the DevBot application.",
    "autoReply.intent.step2": "Open Bot, scroll to Privileged Gateway Intents and turn on Message Content Intent.",
    "autoReply.intent.step3": "Save changes, then restart the bot.",
    "autoReply.intent.after": "After you restart, this warning disappears and rules start working.",
    "autoReply.intent.unknown": "The bot is offline. The panel cannot check the Message Content intent until the bot reconnects.",
    "autoReply.form.titleNew": "Create Auto Reply",
    "autoReply.form.titleEdit": "Edit Auto Reply",
    "autoReply.form.badgeNew": "New",
    "autoReply.form.badgeEdit": "Editing",
    "autoReply.form.trigger": "Trigger *",
    "autoReply.form.triggerPh": "Enter the trigger word or phrase...",
    "autoReply.form.triggerHint": "DevBot replies when a message contains this word or phrase. Upper and lower case do not matter.",
    "autoReply.form.message": "Message",
    "autoReply.form.messagePh": "Enter the reply message...",
    "autoReply.form.mention": "Mention User",
    "autoReply.form.mentionDesc": "Mention the user who triggered the auto-reply.",
    "autoReply.form.attachment": "Attachment",
    "autoReply.form.attachmentChoose": "Click to upload an image",
    "autoReply.form.attachmentReplace": "Click to choose another image",
    "autoReply.form.attachmentRemove": "Remove image",
    "autoReply.form.attachmentHint": "Maximum file size: 5MB. PNG, JPG, WebP or GIF. Optional.",
    "autoReply.form.attachmentTooBig": "Image is too large. Use an image up to 5 MB.",
    "autoReply.form.attachmentBad": "Choose a PNG, JPG, WebP or GIF image.",
    "autoReply.form.embed": "Embed (optional)",
    "autoReply.form.embedHint": "Fill the title or description to send a rich embed with the message.",
    "autoReply.form.enabledChannels": "Enabled Channels",
    "autoReply.form.enabledChannelsHint": "Leave empty to reply in all channels.",
    "autoReply.form.allowedRoles": "Allowed Roles",
    "autoReply.form.allowedRolesHint": "Leave empty to reply to everyone.",
    "autoReply.form.everyone": "Everyone",
    "autoReply.form.create": "Create",
    "autoReply.form.save": "Save",
    "autoReply.form.cancel": "Cancel",
    "autoReply.error.needTrigger": "Add a trigger word or phrase.",
    "autoReply.error.needReply": "Add a message, an embed or an image.",
    "autoReply.card.embed": "Embed",
    "autoReply.card.image": "Image",
    "autoReply.card.mention": "Mention",
  },
  ar: {
    "brand.sub": "لوحة التحكم",
    "nav.workspace": "مساحة العمل",
    "nav.overview": "نظرة عامة",
    "nav.general": "عام",
    "nav.automod": "الحماية التلقائية",
    "nav.generalCommands": "الأوامر العامة",
    "nav.moderation": "الإشراف",
    "nav.logs": "سجل ديسكورد",
    "nav.tickets": "التكتات",
    "server.label": "السيرفر",
    "server.loading": "جاري تحميل السيرفرات…",
    "server.login": "سجل الدخول بديسكورد للإدارة",
    "server.none": "ما في سيرفرات",
    "server.error": "تعذر تحميل السيرفرات",
    "account.login": "تسجيل الدخول بديسكورد",
    "account.loginHint": "شوف سيرفراتك وضيف DevBot لها.",
    "account.logout": "خروج",
    "account.owner": "مالك البوت",
    "account.editor": "محرر",
    "guest.backHome": "→ الرجوع للرئيسية",
    "status.connecting": "جاري الاتصال…",
    "status.online": "البوت متصل",
    "status.offline": "البوت غير متصل",
    "live.online": "البوت متصل",
    "live.offline": "البوت غير متصل",
    "live.unreachable": "تعذر الوصول للوحة",
    "btn.refresh": "تحديث",
    "tab.overview.title": "نظرة عامة",
    "tab.overview.sub": "راقب البوت وأدر كل الأوامر.",
    "tab.general.title": "عام",
    "tab.general.sub": "الرتبة التلقائية ولغة البوت للسيرفر المحدد.",
    "tab.automod.title": "الحماية التلقائية",
    "tab.automod.sub": "احمِ السيرفر المحدد بقواعد AutoMod في ديسكورد.",
    "tab.generalCmds.title": "الأوامر العامة",
    "tab.generalCmds.sub": "فعّل وأوقف واضبط الأوامر العامة.",
    "tab.modCmds.title": "أوامر الإشراف",
    "tab.modCmds.sub": "احمِ سيرفرك بأدوات الإشراف.",
    "tab.logs.title": "سجل ديسكورد",
    "tab.logs.sub": "أرسل أحداث السيرفر للقنوات اللي تختارها، وكل حدث بلونه.",
    "tab.tickets.title": "التكتات",
    "tab.tickets.sub": "نظام تكتات: الفئات، الصلاحيات، لوحة الفتح، وساعات العمل.",
    "tickets.kicker": "الدعم الفني",
    "tickets.intro": "أضف فئات التكت، حدد مين يقدر يديرها، انشر لوحة مجانية في قناة، وخلّي الأعضاء يفتحوا تكتات خاصة.",
    "tickets.loading": "جاري تحميل إعدادات التكتات…",
    "tickets.readOnly": "قراءة فقط",
    "tickets.catCount": "{n} فئة",
    "tickets.openCount": "{n} تكت مفتوح",
    "tickets.loginNeeded": "سجل الدخول بديسكورد عشان تغيّر إعدادات التكتات.",
    "tickets.pickServer": "اختر سيرفر أولاً.",
    "tickets.panel.title": "لوحة فتح التكت",
    "tickets.panel.desc": "انشر رسالة لوحة واحدة مجانية في قناة. الأعضاء يضغطوا زر أو يختاروا فئة من القائمة عشان يفتحوا تكت خاص.",
    "tickets.panel.channel": "قناة اللوحة",
    "tickets.panel.channelHint": "البوت ينشر اللوحة في القناة دي، ولازم يكون عنده صلاحية إرسال الرسائل وتضمين الروابط فيها.",
    "tickets.panel.categories": "الفئات الظاهرة في اللوحة",
    "tickets.panel.noCategories": "أضف فئة تكت أولاً، بعدين انشر اللوحة.",
    "tickets.panel.message": "رسالة اللوحة",
    "tickets.panel.messageHint": "نص عادي، أو وصف الإيمبد لو التضمين مفعّل.",
    "tickets.panel.useEmbed": "استخدام Embed",
    "tickets.panel.useEmbedHint": "إرسال اللوحة كـ Embed باللون اللي تحت.",
    "tickets.panel.color": "لون الإيمبد",
    "tickets.panel.publish": "نشر اللوحة",
    "tickets.panel.republish": "تحديث اللوحة",
    "tickets.panel.publishing": "جاري النشر…",
    "tickets.panel.published": "منشورة",
    "tickets.panel.notPublished": "غير منشورة",
    "tickets.panel.saved": "تم نشر لوحة التكت.",
    "tickets.panel.needChannel": "اختر قناة للوحة التكت.",
    "tickets.panel.needCategories": "اختر فئة واحدة على الأقل للوحة.",
    "tickets.panel.chooseChannel": "اختر قناة…",
    "tickets.settings.title": "إعدادات التكتات",
    "tickets.settings.desc": "سلوك التكتات العام في السيرفر.",
    "tickets.settings.closeOnLeave": "إغلاق التكتات عند المغادرة",
    "tickets.settings.closeOnLeaveHint": "إغلاق كل تكتات العضو المفتوحة لما يخرج من السيرفر.",
    "tickets.settings.workingHours": "ساعات العمل",
    "tickets.settings.workingHoursHint": "منع فتح تكتات خارج الأوقات دي، وإبلاغ الأعضاء بموعد العودة.",
    "tickets.settings.start": "يفتح الساعة",
    "tickets.settings.end": "يقفل الساعة",
    "tickets.settings.timezone": "المنطقة الزمنية",
    "tickets.settings.save": "حفظ الإعدادات",
    "tickets.settings.saving": "جاري الحفظ…",
    "tickets.settings.saved": "تم حفظ إعدادات التكتات.",
    "tickets.perms.title": "الصلاحيات",
    "tickets.perms.desc": "حدد إيه اللي يقدر يعمله مشرفو التكت ومستخدمو التكت. البوت يفحص الصلاحيات مع كل زر.",
    "tickets.perms.admin": "صلاحيات المشرفين",
    "tickets.perms.adminHint": "صاحب السيرفر، أو Administrator، أو رتبة مشرف من الفئة.",
    "tickets.perms.user": "صلاحيات المستخدمين",
    "tickets.perms.userHint": "صاحب التكت والأعضاء المضافين له.",
    "tickets.perms.save": "حفظ الصلاحيات",
    "tickets.perms.saved": "تم حفظ صلاحيات التكت.",
    "tickets.act.claim": "Claim",
    "tickets.act.claimDesc": "استلام التكت لبيان مين اللي بيتابعه.",
    "tickets.act.close": "Close",
    "tickets.act.closeDesc": "حفظ نسخة txt في قناة اللوجات، بعدين حذف قناة التكت.",
    "tickets.act.delete": "Delete",
    "tickets.act.deleteDesc": "حذف قناة التكت فورًا.",
    "tickets.act.add_users": "Add Users",
    "tickets.act.add_usersDesc": "إضافة أعضاء تانيين لقناة التكت.",
    "tickets.act.copy": "Copy",
    "tickets.act.copyDesc": "إرسال نسخة txt من التكت داخل قناة التكت.",
    "tickets.act.reminder": "Reminder",
    "tickets.act.reminderDesc": "إرسال تذكير لصاحب التكت.",
    "tickets.cats.title": "فئات التكتات",
    "tickets.cats.desc": "كل فئة لها قناة وقناة لوجات ورتب مشرفين ونوع عرض وإعدادات إيمبد خاصة.",
    "tickets.cats.add": "إضافة فئة",
    "tickets.cats.adding": "جاري الإضافة…",
    "tickets.cats.empty": "مفيش فئات تكت لسه. أضف فئة للبدء.",
    "tickets.cats.name": "اسم الفئة",
    "tickets.cats.channel": "كاتيجوري التكت",
    "tickets.cats.channelHint": "قنوات التكت الجديدة تتعمل جوه الكاتيجوري دي في ديسكورد.",
    "tickets.cats.noChannel": "بدون كاتيجوري",
    "tickets.cats.chooseChannel": "اختر كاتيجوري…",
    "tickets.cats.log": "قناة اللوجات",
    "tickets.cats.logHint": "أحداث التكت (فتح، استلام، إضافة، إغلاق) تروح هنا. اختياري.",
    "tickets.cats.noLog": "بدون قناة لوجات",
    "tickets.cats.display": "طريقة العرض في اللوحة",
    "tickets.cats.displayButton": "زر",
    "tickets.cats.displaySelect": "قائمة اختيار",
    "tickets.cats.adminRoles": "رتب فريق الدعم",
    "tickets.cats.adminRolesHint": "الأعضاء اللي معاهم رتبة من دي يقدروا يشوفوا ويديروا تكتات الفئة. اختار رتبة أو أكتر.",
    "tickets.cats.description": "وصف قائمة الاختيار",
    "tickets.cats.descriptionHint": "نص اختياري تحت خيار القائمة (حتى 100 حرف).",
    "tickets.cats.emoji": "إيموجي",
    "tickets.cats.emojiHint": "إيموجي عادي، أو مخصص زي <:name:id>.",
    "tickets.cats.useEmbed": "تضمين في اللوحة",
    "tickets.cats.useEmbedHint": "استخدام لون الفئة في إيمبد اللوحة.",
    "tickets.cats.color": "لون الإيمبد",
    "tickets.cats.save": "حفظ الفئة",
    "tickets.cats.saving": "جاري الحفظ…",
    "tickets.cats.saved": "تم حفظ الفئة.",
    "tickets.cats.delete": "حذف",
    "tickets.cats.confirmDelete": "تحذف الفئة دي؟ قنوات التكت الموجودة هتفضل في ديسكورد.",
    "tickets.cats.deleted": "تم حذف الفئة.",
    "tickets.cats.created": "تمت إضافة الفئة.",
    "tickets.cats.needName": "اسم الفئة مطلوب.",
    "tickets.cats.newTitle": "فئة جديدة",
    "tickets.cats.newName": "اسم الفئة الجديدة",
    "tickets.loadError": "تعذر تحميل إعدادات التكتات: {msg}",
    "tickets.summary.categories": "الفئات",
    "tickets.summary.open": "تكتات مفتوحة",
    "tickets.summary.panel": "اللوحة",
    "tickets.summary.schedule": "ساعات العمل",
    "tickets.schedule.always": "مفتوح دائمًا",
    "tickets.schedule.open": "مفتوح الآن",
    "tickets.schedule.closed": "مقفول الآن",
    "tickets.schedule.opensAt": "يفتح {time}",
    "tickets.jump.panel": "اللوحة",
    "tickets.jump.cats": "الفئات",
    "tickets.jump.perms": "الصلاحيات",
    "tickets.jump.settings": "الإعدادات",
    "tickets.sub.details": "بيانات الفئة",
    "tickets.sub.channels": "القنوات",
    "tickets.sub.staff": "الفريق وشكل اللوحة",
    "tickets.roles.loading": "جاري تحميل رتب السيرفر…",
    "tickets.roles.error": "تعذر تحميل رتب السيرفر: {msg}",
    "tickets.roles.retry": "إعادة التحميل",
    "tickets.roles.empty": "مفيش رتب في السيرفر لسه. اعمل رتبة في ديسكورد بعدين أعد التحميل.",
    "tickets.roles.choose": "اختيار رتب الفريق",
    "tickets.roles.search": "ابحث في الرتب…",
    "tickets.roles.count": "تم اختيار {n}",
    "tickets.roles.none": "لم يتم اختيار رتب فريق",
    "tickets.roles.removed": "@رتبة محذوفة ({id})",
    "tickets.roles.noMatch": "مفيش رتب تطابق البحث.",
    "tickets.cats.search": "ابحث في الفئات…",
    "tickets.cats.filterAll": "الكل ({n})",
    "tickets.cats.filterButton": "أزرار ({n})",
    "tickets.cats.filterSelect": "قائمة اختيار ({n})",
    "tickets.cats.filterIssues": "تحتاج إعداد ({n})",
    "tickets.cats.filterEmpty": "مفيش فئات تطابق البحث أو التصفية.",
    "tickets.cats.channelMissing": "كاتيجوري التكت غير موجود",
    "tickets.cats.issueNoChannel": "بدون كاتيجوري",
    "tickets.cats.staffCount": "{n} رتب فريق",
    "tickets.cats.noStaff": "بدون رتب فريق",
    "tickets.cats.unsaved": "تغييرات غير محفوظة",
    "tickets.cats.moveUp": "أعلى",
    "tickets.cats.moveDown": "أسفل",
    "tickets.cats.reordering": "جاري حفظ الترتيب…",
    "tickets.cats.reordered": "تم حفظ ترتيب الفئات.",
    "stat.botStatus": "حالة البوت",
    "stat.latency": "زمن الاستجابة",
    "stat.latencySub": "بينج الاتصال",
    "stat.language": "اللغة",
    "stat.languageSub": "لغة البوت",
    "stat.commands": "الأوامر",
    "stat.commandsSub": "المفعل / الكل",
    "stat.members": "الأعضاء",
    "stat.membersSub": "السيرفر المحدد",
    "stat.disabledSub": "{n} موقوف",
    "stat.notLoaded": "لم يتم التحميل",
    "stat.notConnected": "غير متصل",
    "stat.online": "متصل",
    "stat.offline": "غير متصل",
    "overview.quick": "إجراءات سريعة",
    "quick.general": "الإعدادات العامة",
    "quick.generalSub": "الرتبة التلقائية ولغة البوت لهذا السيرفر.",
    "quick.generalCmds": "الأوامر العامة",
    "quick.generalCmdsSub": "بينج، معلومات عضو، بانرات ومعلومات السيرفر.",
    "quick.modCmds": "أوامر الإشراف",
    "quick.modCmdsSub": "حظر، طرد، تايم أوت، تحذيرات، قنوات وصوت.",
    "quick.automod": "الحماية التلقائية",
    "quick.automodSub": "كلمات ممنوعة، سبام، روابط، منشن، حروف كبيرة ودعوات.",
    "quick.logs": "سجلات ديسكورد",
    "quick.logsSub": "إرسال أحداث السيرفر لقنوات السجلات.",
    "quick.tickets": "التذاكر",
    "quick.ticketsSub": "أقسام الدعم، البانل، الصلاحيات وساعات العمل.",
    "overview.glance": "السيرفر في لمحة",
    "glance.autorole": "الرتبة التلقائية",
    "glance.language": "لغة البوت",
    "glance.automod": "الحماية التلقائية",
    "glance.logs": "سجلات ديسكورد",
    "glance.tickets": "التذاكر",
    "glance.commands": "الأوامر",
    "glance.on": "مفعّل",
    "glance.off": "موقوف",
    "nav.welcome": "الترحيب",
    "tab.welcome.title": "الترحيب",
    "tab.welcome.sub": "رحّب بالأعضاء الجدد برسالة أو صورة أو الاثنين.",
    "quick.welcome": "الترحيب",
    "quick.welcomeSub": "روم الترحيب، الرسالة، الصورة ومنشن العضو.",
    "glance.welcome": "الترحيب",
    "welcome.kicker": "الأعضاء الجدد",
    "welcome.intro": "رحّب بكل عضو جديد برسالة نصية أو صورة ترحيب أو الاثنين. مجاني لكل سيرفر.",
    "welcome.loading": "جاري تحميل إعدادات الترحيب…",
    "welcome.on": "مفعّل",
    "welcome.off": "موقوف",
    "welcome.modeBoth": "رسالة + صورة",
    "welcome.modeText": "رسالة فقط",
    "welcome.modeImage": "صورة فقط",
    "welcome.readOnly": "سجّل الدخول لتعديل الإعدادات",
    "welcome.needServer": "اختر سيرفر لإدارة رسائل الترحيب.",
    "welcome.loadError": "تعذر تحميل إعدادات الترحيب: {msg}",
    "welcome.retry": "حاول مرة أخرى",
    "welcome.enabled": "نظام الترحيب",
    "welcome.enabledDesc": "يرسل ترحيبًا عند دخول عضو جديد لهذا السيرفر.",
    "welcome.channel": "روم الترحيب",
    "welcome.chooseChannel": "اختر روم…",
    "welcome.missingChannel": "روم محذوف ({id})",
    "welcome.noChannels": "لا توجد قنوات نصية في هذا السيرفر بعد.",
    "welcome.statusSection": "نظام الترحيب",
    "welcome.textSection": "الرسالة النصية",
    "welcome.messageEnabled": "إرسال رسالة نصية",
    "welcome.messageEnabledDesc": "ينشر رسالة ترحيب في روم الترحيب.",
    "welcome.messageLabel": "الرسالة",
    "welcome.messageHint": "المتغيرات: {user} الاسم، {username} اسم الحساب، {mention} منشن العضو، {server} السيرفر، {count} عدد الأعضاء، {id} الآيدي.",
    "welcome.mention": "منشن العضو الجديد",
    "welcome.mentionDesc": "فعّله لينبّه العضو. لو مقفول، {mention} يظهر @الاسم بدون تنبيه.",
    "welcome.mentionOffNote": "فعّل الرسالة النصية لاستخدام خيار المنشن.",
    "welcome.imageSection": "صورة الترحيب",
    "welcome.imageEnabled": "إرسال صورة ترحيب",
    "welcome.imageEnabledDesc": "تنشئ كارت فيه صورة حساب العضو.",
    "welcome.showUsername": "إظهار اسم الحساب على الصورة",
    "welcome.showUsernameDesc": "لو مقفول، الصورة تعرض اسم السيرفر بدل اسم العضو.",
    "welcome.imageTitle": "عنوان الصورة",
    "welcome.imageTitleHint": "عنوان صغير في أعلى الكارت.",
    "welcome.imageColor": "لون التمييز",
    "welcome.imageFallback": "لو صورة الحساب أو الاسم مش متاحين، البوت يستخدم صورة افتراضية.",
    "welcome.bgSection": "صورة الخلفية",
    "welcome.bgHint": "استخدم خلفية الكارت الافتراضية أو ارفع صورة خاصة بك. PNG أو JPG أو WebP، بحد أقصى 5 ميجا. الافتراضية تفضل متاحة.",
    "welcome.bgDefault": "الخلفية الافتراضية",
    "welcome.bgCustom": "صورة مخصصة",
    "welcome.bgRestore": "استعادة الافتراضية",
    "welcome.bgUpload": "رفع صورة",
    "welcome.bgReplace": "تغيير الصورة",
    "welcome.bgUploading": "جاري رفع الصورة…",
    "welcome.bgUploaded": "تم حفظ صورة الخلفية.",
    "welcome.bgUploadError": "فشل الرفع: {msg}",
    "welcome.bgTypeError": "اختر صورة PNG أو JPG أو WebP.",
    "welcome.bgSizeError": "الصورة كبيرة جدًا. استخدم صورة بحد أقصى 5 ميجا.",
    "welcome.bgPreviewLabel": "معاينة الخلفية المخصصة",
    "welcome.bgNone": "لا توجد صورة خلفية مخصصة بعد. ارفع صورة لاستخدامها.",
    "welcome.save": "حفظ إعدادات الترحيب",
    "welcome.saving": "جاري الحفظ…",
    "welcome.saved": "تم حفظ إعدادات الترحيب.",
    "welcome.saveError": "تعذر الحفظ: {msg}",
    "welcome.previewTitle": "معاينة",
    "welcome.previewDesc": "عضو تجريبي بقيم النموذج الحالية. مش هتتحفظ غير لما تضغط حفظ.",
    "welcome.previewTextLabel": "الرسالة النصية",
    "welcome.previewImageLabel": "صورة الترحيب",
    "welcome.previewTextOff": "الرسالة النصية مقفولة. هتتبعت الصورة فقط.",
    "welcome.previewImageOff": "صورة الترحيب مقفولة. هتتبعت الرسالة فقط.",
    "welcome.previewLoading": "جاري إنشاء المعاينة…",
    "welcome.previewError": "تعذر إنشاء المعاينة: {msg}",
    "welcome.previewRefresh": "تحديث المعاينة",
    "welcome.previewEmpty": "فعّل الرسالة النصية أو صورة الترحيب قبل الحفظ.",
    "nav.leveling": "المستويات",
    "tab.leveling.title": "المستويات",
    "tab.leveling.sub": "XP والمستويات ورسالة الترقية ورتب المكافآت.",
    "quick.leveling": "المستويات",
    "quick.levelingSub": "XP والمستويات ورسالة الترقية ورتب المكافآت.",
    "glance.leveling": "المستويات",
    "leveling.kicker": "تقدم الأعضاء",
    "leveling.intro": "أضف XP لرسائل الأعضاء، واضبط رسالة الترقية ورتب المكافآت. مجاني لكل سيرفر.",
    "leveling.loading": "جاري تحميل إعدادات المستويات…",
    "leveling.on": "مفعّل",
    "leveling.off": "موقوف",
    "leveling.rewardsBadge": "{n} رتبة مكافأة",
    "leveling.readOnly": "سجل الدخول لتعديل الإعدادات",
    "leveling.needServer": "اختر سيرفر لإدارة نظام المستويات.",
    "leveling.loadError": "تعذر تحميل إعدادات المستويات: {msg}",
    "leveling.retry": "حاول مرة تانية",
    "leveling.enabled": "نظام المستويات",
    "leveling.enabledDesc": "يمنح XP على الرسائل ويعرض المستوى وأوامر /rank و /leaderboard.",
    "leveling.xpSection": "قواعد XP",
    "leveling.xpMin": "أقل XP لكل رسالة",
    "leveling.xpMax": "أكبر XP لكل رسالة",
    "leveling.cooldown": "انتظار بين الرسائل (ثانية)",
    "leveling.cooldownHint": "0 = بدون انتظار بين الرسائل",
    "leveling.antiSpam": "حماية من السبام",
    "leveling.antiSpamDesc": "الأعضاء اللي يرسلوا رسائل كتير في وقت قصير مفيش XP لهم في الفترة دي.",
    "leveling.spamWindow": "مدة نافذة السبام (ثانية)",
    "leveling.spamMax": "أقصى عدد رسائل في النافذة",
    "leveling.levelupSection": "رسالة الترقية",
    "leveling.levelupEnabled": "إرسال رسالة ترقية",
    "leveling.levelupEnabledDesc": "ترسل رسالة لما العضو يوصل لمستوى جديد.",
    "leveling.levelupChannel": "الروم",
    "leveling.sameChannel": "نفس روم الرسالة",
    "leveling.levelupMessage": "الرسالة",
    "leveling.levelupMessageHint": "المتغيرات: {user} منشن، {username}، {level}، {server}، {xp}.",
    "leveling.exemptSection": "الاستثناءات",
    "leveling.exemptChannels": "رومات بدون XP",
    "leveling.exemptRoles": "رتب بدون XP",
    "leveling.noChannels": "لا توجد رومات نصية في السيرفر.",
    "leveling.noRoles": "لا توجد رتب في السيرفر.",
    "leveling.missingChannel": "روم محذوف ({id})",
    "leveling.missingRole": "رتبة محذوفة ({id})",
    "leveling.rewardsSection": "رتب المكافآت",
    "leveling.rewardsDesc": "يمنح رتبة لما العضو يوصل لمستوى معين. لازم رتبة البوت تكون أعلى منها.",
    "leveling.rewardLevel": "المستوى",
    "leveling.rewardRole": "الرتبة",
    "leveling.addReward": "أضف مكافأة",
    "leveling.noRewards": "لا توجد رتب مكافآت بعد.",
    "leveling.remove": "حذف",
    "leveling.save": "حفظ إعدادات المستويات",
    "leveling.saving": "جاري الحفظ…",
    "leveling.saved": "تم حفظ إعدادات المستويات.",
    "leveling.saveError": "تعذر الحفظ: {msg}",
    "leveling.errorRewardRole": "اختر رتبة لكل مكافأة مستوى.",
    "leveling.errorRewardLevel": "مستوى المكافأة يجب أن يكون بين 1 و 1000.",
    "leveling.errorRewardDup": "كل مستوى يقدر يكون له رتبة مكافأة واحدة.",
    "leveling.errorNumbers": "تأكد من الأرقام: أكبر XP لازم يكون أكبر من أو يساوي أقل XP.",
    "leveling.boardTitle": "المتصدرون",
    "leveling.boardDesc": "أعلى الأعضاء في XP. التقدم محفوظ لهذا السيرفر ولا يضيع بعد إعادة تشغيل البوت.",
    "leveling.boardRefresh": "تحديث",
    "leveling.boardLoading": "جاري تحميل المتصدرين…",
    "leveling.boardError": "تعذر تحميل المتصدرين: {msg}",
    "leveling.boardEmpty": "لا يوجد XP بعد. الأعضاء يكسبون XP لما يرسلوا رسائل.",
    "leveling.boardMembers": "أعضاء لديهم XP: {n}",
    "leveling.colRank": "الترتيب",
    "leveling.colMember": "العضو",
    "leveling.colLevel": "المستوى",
    "leveling.colXp": "XP",
    "leveling.colMessages": "الرسائل",
    "leveling.member": "مستخدم {id}",
    "leveling.xpValue": "{xp} XP",
    "leveling.levelValue": "مستوى {level}",
    "leveling.messagesValue": "{n} رسالة",
    "glance.none": "غير محدد",
    "glance.automodN": "{n} من {t} مفعّل",
    "glance.logsN": "{n} حدث مفعّل",
    "glance.ticketsN": "{n} مفتوحة · {c} أقسام",
    "glance.commandsN": "{n} من {t} مفعّل",
    "overview.recent": "آخر التغييرات",
    "recent.empty": "ما في تغييرات في هذه الجلسة.",
    "guilds.title": "سيرفراتك في ديسكورد",
    "guilds.sync": "مزامنة أوامر السلاش",
    "guilds.loading": "جاري التحميل…",
    "guilds.loadError": "تعذر تحميل حساب ديسكورد.",
    "guilds.loginPrompt": "سجل الدخول بديسكورد عشان تشوف سيرفراتك",
    "guilds.loginHint": "تقدر تضيف DevBot لسيرفر عبر ديسكورد بدون تسجيل دخول. سجل الدخول عشان تغير الإعدادات.",
    "guilds.noManage": "ما عندك صلاحية Administrator أو Manage Server في أي سيرفر.",
    "guilds.botIn": "البوت موجود",
    "guilds.addBot": "إضافة DevBot",
    "guilds.needPerm": "تحتاج صلاحية Manage Server",
    "general.autoRole": "الرتبة التلقائية",
    "general.newMembers": "الأعضاء الجدد",
    "general.autoRoleDesc": "أعطِ هذه الرتبة لكل عضو يدخل السيرفر المحدد.",
    "general.role": "الرتبة",
    "general.noAutoRole": "بدون رتبة تلقائية",
    "general.autoRoleHint": "البوت يحتاج صلاحية Manage Roles. اجعل رتبة البوت أعلى من الرتبة المختارة.",
    "general.saveAutoRole": "حفظ الرتبة التلقائية",
    "general.language": "لغة البوت",
    "general.languages3": "3 لغات",
    "general.languageDesc": "اختر لغة البوت ولغة لوحة التحكم في السيرفر المحدد.",
    "general.langHint": "التغيير يطبق فورًا على ردود البوت وعلى لوحة التحكم.",
    "general.savedRole": "تم حفظ الرتبة التلقائية.",
    "general.removedRole": "تم حذف الرتبة التلقائية.",
    "lang.enSub": "إنجليزي",
    "lang.arSub": "عربي",
    "lang.deSub": "ألماني",
    "cmds.searchGeneral": "ابحث في الأوامر…",
    "cmds.searchMod": "ابحث في أوامر الإشراف…",
    "cmds.noMatch": "ما في أوامر تطابق البحث.",
    "cmds.noCommands": "ما في أوامر محملة.",
    "cmds.loginLoad": "سجل الدخول بديسكورد لتحميل الأوامر.",
    "filter.all": "الكل",
    "filter.enabled": "مفعل",
    "filter.disabled": "موقوف",
    "filter.admin": "للأدمن فقط",
    "msg.loginNeeded": "سجل الدخول بديسكورد عشان تغير الإعدادات.",
    "msg.pickServer": "اختر سيرفر أول.",
    "am.intro": "حماية AutoMod من ديسكورد تحمي هذا السيرفر حتى لو البوت متوقف. فعّل الفلتر، وبعدين افتحه عشان تغير إعداداته.",
    "am.loading": "جاري التحميل…",
    "am.activeN": "{n} مفعل",
    "am.selectServer": "اختر سيرفر أول.",
    "am.loginNeeded": "سجل الدخول بديسكورد عشان تدير قواعد AutoMod.",
    "am.loginToChange": "سجل الدخول بديسكورد عشان تغير الإعدادات.",
    "am.toggleTitle": "تفعيل / إيقاف الفلتر",
    "am.expand": "فتح الإعدادات",
    "am.badwords.name": "كشف الكلمات الممنوعة",
    "am.badwords.desc": "اكتشف وعالج الرسائل اللي فيها كلمات أو عبارات ممنوعة",
    "am.spam.name": "كشف السبام",
    "am.spam.desc": "اكتشف وعالج رسائل السبام حسب السرعة والمحتوى",
    "am.links.name": "فلترة الروابط",
    "am.links.desc": "فلترة الرسائل اللي فيها روابط، مع خيار السماح لنطاقات محددة",
    "am.mentions.name": "سبام المنشن",
    "am.mentions.desc": "اكتشف وعالج الرسائل اللي تذكر أعضاء كثير",
    "am.caps.name": "كشف الحروف الكبيرة",
    "am.caps.desc": "اكتشف وعالج الرسائل اللي فيها حروف كبيرة زيادة",
    "am.invites.name": "فلترة دعوات ديسكورد",
    "am.invites.desc": "اكتشف وعالج الرسائل اللي فيها روابط دعوة سيرفرات ديسكورد",
    "am.keywords": "الكلمات الممنوعة",
    "am.addKeyword": "اكتب كلمة واضغط Enter",
    "am.allowed": "الكلمات المسموحة",
    "am.links.allow": "النطاقات المسموحة",
    "am.addDomain": "اكتب نطاق واضغط Enter",
    "am.exemptChannels": "القنوات المستثناة",
    "am.exemptRoles": "الرتب المستثناة",
    "am.exemptChannelsHint": "القواعد تتجاهل الرسائل في القنوات هذه.",
    "am.exemptRolesHint": "القواعد تتجاهل الأعضاء اللي عندهم هذه الرتب.",
    "am.chooseChannels": "اختر القنوات",
    "am.chooseRoles": "اختر الرتب",
    "am.searchChannels": "ابحث في القنوات…",
    "am.searchRoles": "ابحث في الرتب…",
    "am.pickedN": "{n} مختارة",
    "am.noExemptChannels": "لا توجد قنوات مستثناة.",
    "am.noExemptRoles": "لا توجد رتب مستثناة.",
    "am.channelGone": "قناة محذوفة ({id})",
    "am.roleGone": "رتبة محذوفة ({id})",
    "am.noMatch": "لا توجد نتائج.",
    "am.noChannels": "لا توجد قنوات كتابية في السيرفر.",
    "am.noRoles": "لا توجد رتب في هذا السيرفر.",
    "am.dirLoading": "جاري تحميل قنوات ورتب السيرفر…",
    "am.dirError": "تعذر تحميل بيانات السيرفر: {msg}",
    "am.retry": "حاول مرة أخرى",
    "am.saving": "جاري الحفظ…",
    "am.saveOk": "تم الحفظ.",
    "am.saveFailed": "فشل الحفظ.",
    "am.loadError": "تعذر تحميل قواعد AutoMod: {msg}",
    "am.actions": "الإجراءات",
    "am.block": "حظر الرسالة",
    "am.alert": "إرسال تنبيه لقناة",
    "am.logChannel": "قناة السجل",
    "am.noAlert": "بدون قناة تنبيه",
    "am.timeout": "تايم أوت للعضو",
    "am.timeoutDuration": "مدة التايم أوت",
    "am.minutes": "دقائق (0 = إيقاف)",
    "am.limit": "حد المنشنات",
    "am.raid": "حظر هجمات المنشن",
    "am.spamNote": "ديسكورد يحظر الرسائل المتكررة بسرعة تلقائيًا. ديسكورد ما يسمحش بتايم أوت في قواعد السبام، فـ DevBot يطبّق التايم أوت اللي تحت. خلّيها 0 لإيقافه.",
    "am.spamMax": "أقصى عدد رسائل في النافذة",
    "am.spamWindow": "مدة النافذة (ثانية)",
    "am.saved": "تم الحفظ",
    "am.enabled": "مفعل",
    "am.disabled": "موقوف",
    "am.err.keywords": "أضف كلمة واحدة على الأقل أول.",
    "am.err.mention": "حد المنشنات لازم يكون من 1 إلى 75.",
    "am.other": "قواعد ثانية في هذا السيرفر",
    "am.delete": "حذف",
    "am.deleteConfirm": "تحذف قاعدة AutoMod هذه؟",
    "am.deleted": "تم حذف القاعدة.",
    "logs.kicker": "بث الأحداث",
    "logs.intro": "فعّل الأحداث اللي تبي تتابعها. اختر قناة ولون لكل حدث، وبعدين احفظ.",
    "logs.search": "ابحث في أحداث السجل…",
    "logs.loading": "جاري تحميل إعدادات السجل…",
    "logs.saved": "تم الحفظ",
    "logs.save": "حفظ",
    "logs.saving": "جاري الحفظ…",
    "logs.unsaved": "تغييرات غير محفوظة",
    "logs.activeN": "{n} مفعل",
    "logs.channelN": "{n} قناة",
    "logs.channel": "القناة",
    "logs.noChannel": "بدون قناة",
    "logs.color": "لون Hex",
    "logs.pickColor": "اختر لون",
    "logs.badColor": "اكتب لون Hex مثل #5865F2.",
    "logs.selectServer": "اختر سيرفر أول.",
    "logs.loginNeeded": "سجل الدخول بديسكورد عشان تغير إعدادات السجل.",
    "logs.readOnlyShort": "للقراءة فقط",
    "logs.empty": "ما في أحداث سجل تطابق البحث.",
    "logs.group.members": "الأعضاء",
    "logs.group.roles": "الرتب والسيرفر",
    "logs.group.messages": "الرسائل",
    "logs.group.channels": "القنوات والمواضيع",
    "logs.group.voice": "الصوت",
    "logs.member_banned.name": "عضو محظور",
    "logs.member_banned.desc": "عضو ينحظر من السيرفر",
    "logs.member_timeout.name": "عضو في تايم أوت",
    "logs.member_timeout.desc": "عضو ياخذ تايم أوت أو ينفك عنه",
    "logs.member_kicked.name": "عضو مطرود",
    "logs.member_kicked.desc": "عضو ينطرد من السيرفر",
    "logs.member_unbanned.name": "عضو مفكوك الحظر",
    "logs.member_unbanned.desc": "عضو محظور ينفك حظره",
    "logs.member_joined.name": "عضو انضم",
    "logs.member_joined.desc": "عضو جديد يدخل السيرفر",
    "logs.member_left.name": "عضو غادر",
    "logs.member_left.desc": "عضو يترك السيرفر",
    "logs.nickname_changed.name": "تغيير اللقب",
    "logs.nickname_changed.desc": "لقب عضو يتغير",
    "logs.role_given.name": "رتبة معطاة",
    "logs.role_removed.name": "رتبة مسحوبة",
    "logs.role_given.desc": "رتب تنضاف لعضو",
    "logs.role_removed.desc": "رتب تنشال من عضو",
    "logs.role_created.name": "رتبة جديدة",
    "logs.role_created.desc": "رتبة جديدة تنشأ",
    "logs.role_updated.name": "رتبة متعدلة",
    "logs.role_updated.desc": "اسم رتبة أو لونها أو صلاحياتها تتغير",
    "logs.role_deleted.name": "رتبة محذوفة",
    "logs.role_deleted.desc": "رتبة تنحذف",
    "logs.server_updated.name": "السيرفر متعدل",
    "logs.server_updated.desc": "اسم السيرفر أو أيقونته أو إعداداته تتغير",
    "logs.emojis_updated.name": "الإيموجي متعدل",
    "logs.emojis_updated.desc": "إيموجي ينضاف أو يتغير اسمه أو ينحذف",
    "logs.stickers_updated.name": "الملصقات متعدلة",
    "logs.stickers_updated.desc": "ملصق ينضاف أو يتغير أو ينحذف",
    "logs.server_invites.name": "دعوات السيرفر",
    "logs.server_invites.desc": "دعوة سيرفر تنشأ أو تنحذف",
    "logs.message_deleted.name": "رسالة محذوفة",
    "logs.message_deleted.desc": "رسالة واحدة تنحذف",
    "logs.messages_deleted.name": "رسائل محذوفة",
    "logs.messages_deleted.desc": "رسائل تنحذف دفعة واحدة",
    "logs.message_edited.name": "رسالة معدلة",
    "logs.message_edited.desc": "رسالة تتعدل",
    "logs.channel_created.name": "قناة جديدة",
    "logs.channel_created.desc": "قناة جديدة تنشأ",
    "logs.channel_updated.name": "قناة متعدلة",
    "logs.channel_updated.desc": "اسم قناة أو إعداداتها تتغير",
    "logs.channel_deleted.name": "قناة محذوفة",
    "logs.channel_deleted.desc": "قناة تنحذف",
    "logs.thread_created.name": "موضوع جديد",
    "logs.thread_created.desc": "موضوع جديد ينشأ",
    "logs.thread_updated.name": "موضوع متعدل",
    "logs.thread_updated.desc": "موضوع يتغير اسمه أو ينقفل أو ينأرشف",
    "logs.thread_deleted.name": "موضوع محذوف",
    "logs.thread_deleted.desc": "موضوع ينحذف",
    "logs.channel_permissions.name": "صلاحيات القناة",
    "logs.channel_permissions.desc": "صلاحيات القناة تتغير",
    "logs.voice_joined.name": "دخول الصوت",
    "logs.voice_joined.desc": "عضو يدخل قناة صوتية",
    "logs.voice_left.name": "خروج من الصوت",
    "logs.voice_left.desc": "عضو يطلع من قناة صوتية",
    "logs.voice_move.name": "نقل صوتي",
    "logs.voice_move.desc": "مشرف ينقل عضو لقناة ثانية",
    "logs.voice_disconnect.name": "فصل صوتي",
    "logs.voice_disconnect.desc": "مشرف يفصل عضو من الصوت",
    "logs.voice_switched.name": "تبديل صوتي",
    "logs.voice_switched.desc": "عضو ينتقل بين القنوات الصوتية",
    "logs.voice_state.name": "حالة الصوت",
    "logs.voice_state.desc": "تغيير الكتم أو الإخفاء أو البث",
    "nav.applications": "التقديمات",
    "tab.applications.title": "تقديمات الإدارة",
    "tab.applications.sub": "أنشئ نموذج التقديم، انشر اللوحة، وراجع الطلبات.",
    "quick.applications": "تقديمات الإدارة",
    "quick.applicationsSub": "أسئلة النموذج واللوحة وروم المراجعة والرولات.",
    "glance.applications": "التقديمات",
    "applications.kicker": "فريق الإدارة",
    "applications.intro": "أنشئ نموذج التقديم، انشر لوحة، راجع الطلبات في روم، وامنح رولات عند القبول أو الرفض. مجاني لكل سيرفر.",
    "applications.loading": "جاري تحميل إعدادات التقديم…",
    "applications.readOnly": "للقراءة فقط",
    "applications.needServer": "اختر سيرفر لإدارة التقديمات.",
    "applications.loadError": "تعذر تحميل إعدادات التقديم: {msg}",
    "applications.retry": "حاول مرة أخرى",
    "applications.loginNeeded": "سجل الدخول بديسكورد لتعديل إعدادات التقديم.",
    "applications.pickServer": "اختر سيرفر أولاً.",
    "applications.badgeQuestions": "{n} سؤال",
    "applications.badgePending": "{n} قيد المراجعة",
    "applications.panel.title": "لوحة التقديم",
    "applications.panel.desc": "اختر روم وانشر اللوحة. الزر يفتح النموذج الحالي خطوة بخطوة في ديسكورد.",
    "applications.panel.channel": "روم اللوحة",
    "applications.panel.chooseChannel": "اختر روم",
    "applications.panel.channelHint": "البوت يحتاج صلاحيات إرسال الرسائل وتضمين الروابط في هذا الروم.",
    "applications.panel.panelTitle": "عنوان اللوحة",
    "applications.panel.panelDescription": "وصف اللوحة",
    "applications.panel.buttonLabel": "نص الزر",
    "applications.panel.color": "لون اللوحة",
    "applications.panel.published": "منشورة",
    "applications.panel.notPublished": "غير منشورة",
    "applications.panel.publish": "نشر اللوحة",
    "applications.panel.republish": "نشر مرة أخرى",
    "applications.panel.publishing": "جاري النشر…",
    "applications.panel.publishedMsg": "تم نشر لوحة التقديم.",
    "applications.panel.needChannel": "اختر روم للوحة.",
    "applications.panel.needQuestions": "أضف سؤالاً واحداً على الأقل قبل النشر.",
    "applications.panel.needReview": "اختر روم المراجعة أولاً.",
    "applications.review.title": "المراجعة والقرارات",
    "applications.review.desc": "الطلبات تنزل في روم المراجعة. رولات المراجعة أو صاحب السيرفر أو الإداريون يقدروا يقبلوا أو يرفضوا هناك.",
    "applications.review.channel": "روم المراجعة",
    "applications.review.chooseChannel": "اختر روم المراجعة",
    "applications.review.channelHint": "الطلبات الجديدة وإجاباتها تتبعت هنا.",
    "applications.review.reviewerRoles": "رولات المراجعة",
    "applications.review.reviewerRolesHint": "الأعضاء اللي معاهم هذه الرولات يقدروا يراجعوا الطلبات ويقبلوها أو يرفضوها.",
    "applications.review.acceptRoles": "رولات عند القبول",
    "applications.review.acceptRolesHint": "تتضاف للمتقدم عند القبول. اختر رول أو أكثر.",
    "applications.review.rejectRoles": "رولات عند الرفض",
    "applications.review.rejectRolesHint": "تتضاف للمتقدم عند الرفض. اختر رول أو أكثر.",
    "applications.review.acceptMessage": "رسالة القبول (خاص)",
    "applications.review.acceptMessageHint": "تتبعت للمتقدم بعد القبول.",
    "applications.review.rejectMessage": "رسالة الرفض (خاص)",
    "applications.review.rejectMessageHint": "تتبعت للمتقدم بعد الرفض.",
    "applications.review.variablesHint": "المتغيرات: {user}، {username}، {server}، {decision}، {application}، {reviewer}.",
    "applications.review.rolesEmpty": "لا توجد رولات محملة لهذا السيرفر.",
    "applications.review.roleMissing": "رول محذوف ({id})",
    "applications.review.save": "حفظ إعدادات المراجعة",
    "applications.review.saving": "جاري الحفظ…",
    "applications.review.saved": "تم حفظ إعدادات التقديم.",
    "applications.q.title": "أسئلة النموذج",
    "applications.q.desc": "أضف أي عدد من الأسئلة واكتب السؤال طويل براحتك. الإجابة تسمح بحتى 4000 حرف، وهو أقصى حد في ديسكورد. ديسكورد يعرض 5 أسئلة في كل خطوة، فالنموذج الطويل يفتح على خطوات.",
    "applications.q.label": "السؤال",
    "applications.q.labelPh": "اكتب السؤال (حتى 2000 حرف)",
    "applications.q.help": "نص مساعد",
    "applications.q.helpPh": "تلميح اختياري تحت السؤال (حتى 100 حرف)",

    "applications.q.required": "إجباري",
    "applications.q.optional": "اختياري",
    "applications.q.add": "إضافة سؤال",
    "applications.q.adding": "جاري الإضافة…",
    "applications.q.save": "حفظ السؤال",
    "applications.q.saved": "تم حفظ السؤال.",
    "applications.q.deleted": "تم حذف السؤال.",
    "applications.q.delete": "حذف",
    "applications.q.confirmDelete": "حذف هذا السؤال؟ الطلبات المحفوظة تحتفظ بإجاباتها.",
    "applications.q.needLabel": "نص السؤال مطلوب.",
    "applications.q.moveUp": "تحريك لأعلى",
    "applications.q.moveDown": "تحريك لأسفل",
    "applications.q.reordered": "تم حفظ ترتيب الأسئلة.",
    "applications.q.empty": "لا توجد أسئلة بعد. أضف أول سؤال من الأعلى.",
    "applications.q.limitNote": "ديسكورد يعرض أول 45 حرف بس من السؤال جوه الفورم، والنص المساعد حتى 100 حرف. السؤال كامل بيظهر في روم المراجعة وهنا.",
    "applications.list.title": "الطلبات المرسلة",
    "applications.list.desc": "الطلبات المحفوظة لهذا السيرفر. اقبلها أو ارفضها من روم المراجعة في ديسكورد.",
    "applications.list.empty": "لا توجد طلبات بعد.",
    "applications.list.submitted": "تاريخ الإرسال",
    "applications.list.reviewer": "راجعها",
    "applications.list.rolesApplied": "{n} رول تم تطبيقه",
    "applications.list.roleError": "خطأ في الرولات",
    "applications.list.dmSent": "النتيجة اتبعتت في رسالة خاصة",
    "applications.list.dmFailed": "فشل إرسال الرسالة الخاصة",
    "applications.list.dmNone": "لا توجد رسالة خاصة",
    "applications.list.answers": "الإجابات",
    "applications.list.noAnswers": "لا توجد إجابات محفوظة.",
    "applications.list.unreviewed": "لم تتم المراجعة بعد",
    "nav.autoReply": "الرد التلقائي",
    "tab.autoReply.title": "الرد التلقائي",
    "tab.autoReply.sub": "رد تلقائي على الرسائل المطابقة بقواعد خاصة بك.",
    "quick.autoReply": "الرد التلقائي",
    "quick.autoReplySub": "ردود تلقائية على الكلمات المفتاحية بنص أو إيمبد.",
    "glance.autoReply": "الرد التلقائي",
    "glance.autoReplyN": "{n}/{t} مفعل",
    "autoReply.kicker": "ردود تلقائية",
    "autoReply.intro": "اكتب قواعد ترد على رسائل الأعضاء بدلاً عنك. اختر طريقة المطابقة ونوع الرد والأماكن والأشخاص ووقت الانتظار. مجاني لكل سيرفر.",
    "autoReply.loading": "جاري تحميل قواعد الرد التلقائي…",
    "autoReply.readOnly": "سجل الدخول لتعديل الإعدادات",
    "autoReply.needServer": "اختر سيرفر لإدارة قواعد الرد التلقائي.",
    "autoReply.loadError": "تعذر تحميل قواعد الرد التلقائي: {msg}",
    "autoReply.retry": "حاول مرة أخرى",
    "autoReply.pickServer": "اختر سيرفر أولاً.",
    "autoReply.badge": "{n} قاعدة",
    "autoReply.addRule": "إضافة قاعدة",
    "autoReply.searchPh": "ابحث في القواعد أو الكلمات أو الردود…",
    "autoReply.empty": "لا توجد قواعد رد تلقائي بعد. أضف أول قاعدة للبدء.",
    "autoReply.emptyFiltered": "لا توجد قواعد مطابقة للبحث أو التصفية.",
    "autoReply.saved": "تم حفظ قاعدة الرد التلقائي.",
    "autoReply.deleted": "تم حذف قاعدة الرد التلقائي.",
    "autoReply.enabled": "القاعدة \"{name}\" مفعلة.",
    "autoReply.disabled": "القاعدة \"{name}\" معطلة.",
    "autoReply.confirmDelete": "حذف القاعدة \"{name}\"؟ لا يمكن التراجع عن هذا.",
    "autoReply.saveFailed": "تعذر حفظ القاعدة. حاول مرة أخرى.",
    "autoReply.variablesHint": "المتغيرات: {vars}",
    "autoReply.embedTitle": "عنوان الإيمبد",
    "autoReply.embedTitlePh": "عنوان قصير اختياري",
    "autoReply.embedDesc": "وصف الإيمبد",
    "autoReply.embedColor": "لون الإيمبد",
    "autoReply.textLabel": "نص الرد",
    "autoReply.textPh": "اكتب نص الرد…",
    "autoReply.replyN": "الرد {n}",
    "autoReply.addResponse": "+ إضافة رد",
    "autoReply.removeResponse": "حذف",
    "autoReply.typeText": "نص",
    "autoReply.typeEmbed": "إيمبد",
    "autoReply.match.exact": "تطابق الرسالة بالكامل",
    "autoReply.match.contains": "الرسالة تحتوي على",
    "autoReply.match.starts_with": "الرسالة تبدأ بـ",
    "autoReply.mode.fixed": "أول رد فقط",
    "autoReply.mode.random": "رد عشوائي",
    "autoReply.scope.all": "الكل",
    "autoReply.scope.only": "هذه فقط",
    "autoReply.scope.exclude": "الكل ما عدا هذه",
    "autoReply.scope.onlyN": "{n} مختارة فقط",
    "autoReply.scope.exceptN": "ما عدا {n}",
    "autoReply.cooldownScope.rule": "السيرفر كله",
    "autoReply.cooldownScope.user": "كل عضو لوحده",
    "autoReply.missingItem": "محذوف ({id})",
    "autoReply.noneLoaded": "لا توجد عناصر محملة بعد",
    "autoReply.editor.titleNew": "قاعدة جديدة",
    "autoReply.editor.titleEdit": "تعديل القاعدة",
    "autoReply.editor.badgeNew": "جديدة",
    "autoReply.editor.badgeEdit": "تعديل",
    "autoReply.editor.name": "اسم القاعدة",
    "autoReply.editor.namePh": "مثال: ترحيب",
    "autoReply.editor.nameHint": "اختياري. يساعدك في إيجاد القاعدة في القائمة.",
    "autoReply.editor.enabled": "القاعدة مفعلة",
    "autoReply.editor.enabledDesc": "أطفئها للاحتفاظ بالقاعدة من غير إرسال ردود.",
    "autoReply.editor.match": "نوع المطابقة",
    "autoReply.editor.matchHint": "كيف يقارن DevBot الرسالة بالكلمات المفتاحية بالأسفل.",
    "autoReply.editor.ignoreCase": "تجاهل حالة الأحرف",
    "autoReply.editor.ignoreCaseDesc": "عند التفعيل، Hello و hello يطابقان نفس الكلمة.",
    "autoReply.editor.triggers": "الكلمات المفتاحية",
    "autoReply.editor.triggersPh": "كلمة في كل سطر",
    "autoReply.editor.triggersHint": "كلمة في كل سطر، حتى 10. القاعدة ترد عند تطابق أي كلمة منها.",
    "autoReply.editor.responseMode": "طريقة اختيار الرد",
    "autoReply.editor.responseModeHint": "أرسل أول رد دائماً، أو اختر رداً عشوائياً.",
    "autoReply.editor.responses": "الردود",
    "autoReply.editor.noResponses": "لا توجد ردود بعد. أضف رداً بالأسفل.",
    "autoReply.editor.cooldown": "وقت الانتظار (بالثواني)",
    "autoReply.editor.cooldownHint": "0 بدون انتظار. ينتظر الأعضاء هذه المدة قبل أن ترد القاعدة مرة أخرى.",
    "autoReply.editor.cooldownScope": "الانتظار يشمل",
    "autoReply.editor.cooldownScopeHint": "السيرفر كله يتشارك الانتظار، أو كل عضو ينتظر لوحده.",
    "autoReply.editor.stopAfterMatch": "رد واحد لكل رسالة",
    "autoReply.editor.stopAfterMatchDesc": "عند التفعيل، يتوقف DevBot بعد تطابق هذه القاعدة ولا يرسل ردود قواعد أخرى.",
    "autoReply.editor.ignoreBots": "تجاهل رسائل البوتات",
    "autoReply.editor.ignoreBotsDesc": "عند التفعيل، رسائل البوتات لا تشغل هذه القاعدة.",
    "autoReply.editor.ignoreWebhooks": "تجاهل رسائل الويب هوك",
    "autoReply.editor.ignoreWebhooksDesc": "عند التفعيل، الرسائل المرسلة من الويب هوك لا تشغل هذه القاعدة.",
    "autoReply.editor.channels": "الرومات",
    "autoReply.editor.channelsHint": "كل الرومات، أو المختارة فقط، أو الكل ما عداها. اضغط Ctrl لاختيار أكثر من روم.",
    "autoReply.editor.roles": "الرولات",
    "autoReply.editor.rolesHint": "كل الأعضاء، أو أصحاب الرولات المختارة فقط، أو كل من ليس له هذه الرولات. اضغط Ctrl لاختيار أكثر من رول.",
    "autoReply.editor.save": "حفظ القاعدة",
    "autoReply.editor.cancel": "إلغاء",
    "autoReply.editor.saving": "جاري الحفظ…",
    "autoReply.card.on": "مفعلة",
    "autoReply.card.off": "معطلة",
    "autoReply.card.replies": "{n} رد",
    "autoReply.card.edit": "تعديل",
    "autoReply.card.enable": "تفعيل",
    "autoReply.card.disable": "تعطيل",
    "autoReply.card.delete": "حذف",
    "autoReply.card.cooldownRule": "انتظار: {n} ثانية للجميع",
    "autoReply.card.cooldownUser": "انتظار: {n} ثانية لكل عضو",
    "autoReply.card.noCooldown": "بدون انتظار",
    "autoReply.card.ignoreCase": "يتجاهل حالة الأحرف",
    "autoReply.card.caseSensitive": "حساس لحالة الأحرف",
    "autoReply.card.botsOn": "البوتات أيضاً تشغل هذه القاعدة.",
    "autoReply.error.noTriggers": "أضف كلمة مفتاحية واحدة على الأقل.",
    "autoReply.error.noResponses": "أضف رداً واحداً على الأقل.",
    "autoReply.error.emptyResponse": "اكتب نص الرد، أو عنوان أو وصف الإيمبد.",
    "autoReply.intent.title": "خاصية Message Content متوقفة",
    "autoReply.intent.desc": "DevBot لا يستطيع قراءة نص الرسائل بدون خاصية Message Content. القواعد تتحفظ لكنها لن ترد.",
    "autoReply.intent.step1": "افتح Discord Developer Portal واختر تطبيق DevBot.",
    "autoReply.intent.step2": "افتح Bot، وانزل إلى Privileged Gateway Intents وفعل Message Content Intent.",
    "autoReply.intent.step3": "احفظ التغييرات ثم أعد تشغيل البوت.",
    "autoReply.intent.after": "بعد إعادة التشغيل يختفي هذا التنبيه وتبدأ القواعد بالعمل.",
    "autoReply.intent.unknown": "البوت غير متصل. البانل لا يستطيع فحص خاصية Message Content حتى يرجع البوت.",
    "autoReply.form.titleNew": "إنشاء رد تلقائي",
    "autoReply.form.titleEdit": "تعديل الرد التلقائي",
    "autoReply.form.badgeNew": "جديد",
    "autoReply.form.badgeEdit": "تعديل",
    "autoReply.form.trigger": "الكلمة المفتاحية *",
    "autoReply.form.triggerPh": "اكتب الكلمة أو العبارة...",
    "autoReply.form.triggerHint": "DevBot يرد لما الرسالة تحتوي على الكلمة أو العبارة دي. حالة الأحرف مش فارقة.",
    "autoReply.form.message": "الرسالة",
    "autoReply.form.messagePh": "اكتب نص الرد...",
    "autoReply.form.mention": "منشن العضو",
    "autoReply.form.mentionDesc": "منشن العضو اللي شغّل الرد التلقائي.",
    "autoReply.form.attachment": "مرفق",
    "autoReply.form.attachmentChoose": "اضغط لرفع صورة",
    "autoReply.form.attachmentReplace": "اضغط لاختيار صورة أخرى",
    "autoReply.form.attachmentRemove": "حذف الصورة",
    "autoReply.form.attachmentHint": "أقصى حجم: 5 ميجا. PNG أو JPG أو WebP أو GIF. اختياري.",
    "autoReply.form.attachmentTooBig": "الصورة كبيرة أوي. استخدم صورة لحد 5 ميجا.",
    "autoReply.form.attachmentBad": "اختر صورة PNG أو JPG أو WebP أو GIF.",
    "autoReply.form.embed": "إيمبد (اختياري)",
    "autoReply.form.embedHint": "املأ العنوان أو الوصف لإرسال إيمبد مع الرسالة.",
    "autoReply.form.enabledChannels": "الرومات المفعّلة",
    "autoReply.form.enabledChannelsHint": "اتركه فاضي للرد في كل الرومات.",
    "autoReply.form.allowedRoles": "الرولات المسموحة",
    "autoReply.form.allowedRolesHint": "اتركه فاضي للرد على الجميع.",
    "autoReply.form.everyone": "الجميع",
    "autoReply.form.create": "إنشاء",
    "autoReply.form.save": "حفظ",
    "autoReply.form.cancel": "إلغاء",
    "autoReply.error.needTrigger": "أضف كلمة أو عبارة مفتاحية.",
    "autoReply.error.needReply": "أضف رسالة أو إيمبد أو صورة.",
    "autoReply.card.embed": "إيمبد",
    "autoReply.card.image": "صورة",
    "autoReply.card.mention": "منشن",
  },
  de: {
    "brand.sub": "Systemsteuerung",
    "nav.workspace": "Arbeitsbereich",
    "nav.overview": "Übersicht",
    "nav.general": "Allgemein",
    "nav.automod": "Auto-Mod",
    "nav.generalCommands": "Allgemeine Befehle",
    "nav.moderation": "Moderation",
    "nav.logs": "Discord-Protokolle",
    "nav.tickets": "Tickets",
    "server.label": "Server",
    "server.loading": "Server werden geladen…",
    "server.login": "Mit Discord anmelden",
    "server.none": "Keine Server gefunden",
    "server.error": "Server konnten nicht geladen werden",
    "account.login": "Mit Discord anmelden",
    "account.loginHint": "Sieh deine Server und füge DevBot hinzu.",
    "account.logout": "Abmelden",
    "account.owner": "Bot-Besitzer",
    "account.editor": "Bearbeiter",
    "guest.backHome": "← Zur Startseite",
    "status.connecting": "Verbinde…",
    "status.online": "Bot ist online",
    "status.offline": "Bot ist offline",
    "live.online": "Bot online",
    "live.offline": "Bot offline",
    "live.unreachable": "Panel nicht erreichbar",
    "btn.refresh": "Aktualisieren",
    "tab.overview.title": "Übersicht",
    "tab.overview.sub": "Überwache deinen Bot und verwalte alle Befehle.",
    "tab.general.title": "Allgemein",
    "tab.general.sub": "Auto-Rolle und Bot-Sprache für den gewählten Server.",
    "tab.automod.title": "Auto-Mod",
    "tab.automod.sub": "Schütze den gewählten Server mit Discord AutoMod.",
    "tab.generalCmds.title": "Allgemeine Befehle",
    "tab.generalCmds.sub": "Allgemeine Befehle aktivieren, deaktivieren und einstellen.",
    "tab.modCmds.title": "Moderationsbefehle",
    "tab.modCmds.sub": "Schütze deinen Server mit Moderationswerkzeugen.",
    "tab.logs.title": "Discord-Protokolle",
    "tab.logs.sub": "Sende Server-Ereignisse an die Kanäle deiner Wahl, jedes mit eigener Farbe.",
    "tab.tickets.title": "Tickets",
    "tab.tickets.sub": "Support-Tickets: Kategorien, Rechte, Panel und Arbeitszeiten.",
    "tickets.kicker": "Support",
    "tickets.intro": "Erstelle Ticket-Kategorien, wähle wer sie verwaltet, veröffentliche ein kostenloses Panel in einem Kanal und lass Mitglieder private Ticket-Kanäle öffnen.",
    "tickets.loading": "Ticket-Einstellungen werden geladen…",
    "tickets.readOnly": "Nur lesen",
    "tickets.catCount": "{n} Kategorien",
    "tickets.openCount": "{n} offene Tickets",
    "tickets.loginNeeded": "Melde dich mit Discord an, um Ticket-Einstellungen zu ändern.",
    "tickets.pickServer": "Wähle zuerst einen Server.",
    "tickets.panel.title": "Ticket-Panel",
    "tickets.panel.desc": "Poste ein kostenloses Panel in einem Kanal. Mitglieder klicken einen Button oder wählen eine Kategorie und öffnen so ein privates Ticket.",
    "tickets.panel.channel": "Panel-Kanal",
    "tickets.panel.channelHint": "Der Bot postet das Panel hier. Er braucht dort Nachrichten senden und Links einbetten.",
    "tickets.panel.categories": "Kategorien im Panel",
    "tickets.panel.noCategories": "Füge zuerst eine Ticket-Kategorie hinzu und veröffentliche dann das Panel.",
    "tickets.panel.message": "Panel-Nachricht",
    "tickets.panel.messageHint": "Klartext oder die Embed-Beschreibung, wenn Embeds an sind.",
    "tickets.panel.useEmbed": "Embed verwenden",
    "tickets.panel.useEmbedHint": "Panel als Embed mit der Farbe unten senden.",
    "tickets.panel.color": "Embed-Farbe",
    "tickets.panel.publish": "Panel veröffentlichen",
    "tickets.panel.republish": "Panel aktualisieren",
    "tickets.panel.publishing": "Wird veröffentlicht…",
    "tickets.panel.published": "Veröffentlicht",
    "tickets.panel.notPublished": "Nicht veröffentlicht",
    "tickets.panel.saved": "Ticket-Panel veröffentlicht.",
    "tickets.panel.needChannel": "Wähle einen Kanal für das Ticket-Panel.",
    "tickets.panel.needCategories": "Wähle mindestens eine Kategorie für das Panel.",
    "tickets.panel.chooseChannel": "Kanal wählen…",
    "tickets.settings.title": "Ticket-Einstellungen",
    "tickets.settings.desc": "Allgemeines Ticket-Verhalten für diesen Server.",
    "tickets.settings.closeOnLeave": "Tickets beim Verlassen schließen",
    "tickets.settings.closeOnLeaveHint": "Alle offenen Tickets eines Mitglieds schließen, wenn es den Server verlässt.",
    "tickets.settings.workingHours": "Arbeitszeiten",
    "tickets.settings.workingHoursHint": "Ticket-Erstellung außerhalb dieser Zeiten blockieren und Mitgliedern sagen, wann es wieder öffnet.",
    "tickets.settings.start": "Öffnet um",
    "tickets.settings.end": "Schließt um",
    "tickets.settings.timezone": "Zeitzone",
    "tickets.settings.save": "Einstellungen speichern",
    "tickets.settings.saving": "Speichern…",
    "tickets.settings.saved": "Ticket-Einstellungen gespeichert.",
    "tickets.perms.title": "Rechte",
    "tickets.perms.desc": "Lege fest, was Ticket-Admins und Ticket-Nutzer tun dürfen. Der Bot prüft die Rechte bei jedem Button.",
    "tickets.perms.admin": "Admin-Rechte",
    "tickets.perms.adminHint": "Server-Inhaber, Administrator oder eine Admin-Rolle der Kategorie.",
    "tickets.perms.user": "Benutzer-Rechte",
    "tickets.perms.userHint": "Der Ticket-Inhaber und hinzugefügte Mitglieder.",
    "tickets.perms.save": "Rechte speichern",
    "tickets.perms.saved": "Ticket-Rechte gespeichert.",
    "tickets.act.claim": "Claim",
    "tickets.act.claimDesc": "Ticket übernehmen und zeigen, wer es bearbeitet.",
    "tickets.act.close": "Close",
    "tickets.act.closeDesc": "Eine .txt-Kopie in den Log-Kanal speichern und dann den Ticket-Kanal löschen.",
    "tickets.act.delete": "Delete",
    "tickets.act.deleteDesc": "Den Ticket-Kanal sofort löschen.",
    "tickets.act.add_users": "Add Users",
    "tickets.act.add_usersDesc": "Weitere Mitglieder zum Ticket-Kanal hinzufügen.",
    "tickets.act.copy": "Copy",
    "tickets.act.copyDesc": "Eine .txt-Kopie des Tickets im Ticket-Kanal senden.",
    "tickets.act.reminder": "Reminder",
    "tickets.act.reminderDesc": "Eine Erinnerung an den Ticket-Inhaber senden.",
    "tickets.cats.title": "Ticket-Kategorien",
    "tickets.cats.desc": "Jede Kategorie hat einen eigenen Kanal, Log-Kanal, Admin-Rollen, Anzeigetyp und Embed-Einstellungen.",
    "tickets.cats.add": "Kategorie hinzufügen",
    "tickets.cats.adding": "Wird hinzugefügt…",
    "tickets.cats.empty": "Noch keine Ticket-Kategorien. Füge eine hinzu.",
    "tickets.cats.name": "Kategoriename",
    "tickets.cats.channel": "Ticket-Kategoriekanal",
    "tickets.cats.channelHint": "Neue Ticket-Kanäle entstehen in dieser Discord-Kategorie.",
    "tickets.cats.noChannel": "Keine Kategorie",
    "tickets.cats.chooseChannel": "Kategorie wählen…",
    "tickets.cats.log": "Log-Kanal",
    "tickets.cats.logHint": "Ticket-Ereignisse (öffnen, übernehmen, hinzufügen, schließen) landen hier. Optional.",
    "tickets.cats.noLog": "Kein Log-Kanal",
    "tickets.cats.display": "Anzeige im Panel",
    "tickets.cats.displayButton": "Button",
    "tickets.cats.displaySelect": "Auswahlmenü",
    "tickets.cats.adminRoles": "Team-Rollen",
    "tickets.cats.adminRolesHint": "Mitglieder mit diesen Rollen können Tickets dieser Kategorie sehen und verwalten. Wähle eine oder mehrere Rollen.",
    "tickets.cats.description": "Beschreibung im Auswahlmenü",
    "tickets.cats.descriptionHint": "Optionaler Text unter der Menüoption (max. 100 Zeichen).",
    "tickets.cats.emoji": "Emoji",
    "tickets.cats.emojiHint": "Ein normales Emoji oder ein eigenes wie <:name:id>.",
    "tickets.cats.useEmbed": "Im Panel einbetten",
    "tickets.cats.useEmbedHint": "Die Farbe dieser Kategorie im Panel-Embed verwenden.",
    "tickets.cats.color": "Embed-Farbe",
    "tickets.cats.save": "Kategorie speichern",
    "tickets.cats.saving": "Speichern…",
    "tickets.cats.saved": "Kategorie gespeichert.",
    "tickets.cats.delete": "Löschen",
    "tickets.cats.confirmDelete": "Diese Kategorie löschen? Bestehende Ticket-Kanäle bleiben in Discord.",
    "tickets.cats.deleted": "Kategorie gelöscht.",
    "tickets.cats.created": "Kategorie hinzugefügt.",
    "tickets.cats.needName": "Kategoriename ist erforderlich.",
    "tickets.cats.newTitle": "Neue Kategorie",
    "tickets.cats.newName": "Name der neuen Kategorie",
    "tickets.loadError": "Ticket-Einstellungen konnten nicht geladen werden: {msg}",
    "tickets.summary.categories": "Kategorien",
    "tickets.summary.open": "Offene Tickets",
    "tickets.summary.panel": "Panel",
    "tickets.summary.schedule": "Arbeitszeiten",
    "tickets.schedule.always": "Immer offen",
    "tickets.schedule.open": "Jetzt offen",
    "tickets.schedule.closed": "Jetzt geschlossen",
    "tickets.schedule.opensAt": "Öffnet {time}",
    "tickets.jump.panel": "Panel",
    "tickets.jump.cats": "Kategorien",
    "tickets.jump.perms": "Rechte",
    "tickets.jump.settings": "Einstellungen",
    "tickets.sub.details": "Kategorie-Details",
    "tickets.sub.channels": "Kanäle",
    "tickets.sub.staff": "Team und Panel-Aussehen",
    "tickets.roles.loading": "Server-Rollen werden geladen…",
    "tickets.roles.error": "Server-Rollen konnten nicht geladen werden: {msg}",
    "tickets.roles.retry": "Neu laden",
    "tickets.roles.empty": "Noch keine Rollen auf diesem Server. Erstelle eine Rolle in Discord und lade neu.",
    "tickets.roles.choose": "Team-Rollen wählen",
    "tickets.roles.search": "Rollen suchen…",
    "tickets.roles.count": "{n} ausgewählt",
    "tickets.roles.none": "Keine Team-Rollen gewählt",
    "tickets.roles.removed": "@Gelöschte Rolle ({id})",
    "tickets.roles.noMatch": "Keine Rollen passen zur Suche.",
    "tickets.cats.search": "Kategorien suchen…",
    "tickets.cats.filterAll": "Alle ({n})",
    "tickets.cats.filterButton": "Buttons ({n})",
    "tickets.cats.filterSelect": "Auswahlmenü ({n})",
    "tickets.cats.filterIssues": "Einrichtung fehlt ({n})",
    "tickets.cats.filterEmpty": "Keine Kategorien passen zu Suche oder Filter.",
    "tickets.cats.channelMissing": "Kategoriekanal fehlt",
    "tickets.cats.issueNoChannel": "Kein Kategoriekanal",
    "tickets.cats.staffCount": "{n} Team-Rollen",
    "tickets.cats.noStaff": "Keine Team-Rollen",
    "tickets.cats.unsaved": "Ungespeicherte Änderungen",
    "tickets.cats.moveUp": "Nach oben",
    "tickets.cats.moveDown": "Nach unten",
    "tickets.cats.reordering": "Reihenfolge wird gespeichert…",
    "tickets.cats.reordered": "Kategorie-Reihenfolge gespeichert.",
    "stat.botStatus": "Bot-Status",
    "stat.latency": "Latenz",
    "stat.latencySub": "WebSocket-Ping",
    "stat.language": "Sprache",
    "stat.languageSub": "Bot-Sprache",
    "stat.commands": "Befehle",
    "stat.commandsSub": "Aktiv / Gesamt",
    "stat.members": "Mitglieder",
    "stat.membersSub": "Gewählter Server",
    "stat.disabledSub": "{n} deaktiviert",
    "stat.notLoaded": "Nicht geladen",
    "stat.notConnected": "Nicht verbunden",
    "stat.online": "Online",
    "stat.offline": "Offline",
    "overview.quick": "Schnellaktionen",
    "quick.general": "Allgemeine Einstellungen",
    "quick.generalSub": "Auto-Rolle und Bot-Sprache für diesen Server.",
    "quick.generalCmds": "Allgemeine Befehle",
    "quick.generalCmdsSub": "Ping, Nutzerinfo, Banner und Serverinfo.",
    "quick.modCmds": "Moderationsbefehle",
    "quick.modCmdsSub": "Bann, Kick, Timeout, Verwarnungen, Kanäle und Voice.",
    "quick.automod": "Auto Mod",
    "quick.automodSub": "Schimpfwörter, Spam, Links, Erwähnungen, Caps und Einladungen.",
    "quick.logs": "Discord-Logs",
    "quick.logsSub": "Server-Ereignisse an Log-Kanäle senden.",
    "quick.tickets": "Tickets",
    "quick.ticketsSub": "Support-Kategorien, Panel, Rechte und Arbeitszeiten.",
    "overview.glance": "Server im Überblick",
    "glance.autorole": "Auto-Rolle",
    "glance.language": "Bot-Sprache",
    "glance.automod": "Auto Mod",
    "glance.logs": "Discord-Logs",
    "glance.tickets": "Tickets",
    "glance.commands": "Befehle",
    "glance.on": "An",
    "glance.off": "Aus",
    "nav.welcome": "Willkommen",
    "tab.welcome.title": "Willkommen",
    "tab.welcome.sub": "Begrüße neue Mitglieder mit Nachricht, Bild oder beidem.",
    "quick.welcome": "Willkommen",
    "quick.welcomeSub": "Willkommenskanal, Text, Bild und Erwähnung.",
    "glance.welcome": "Willkommen",
    "welcome.kicker": "Neue Mitglieder",
    "welcome.intro": "Begrüße jedes neue Mitglied mit Text, Willkommensbild oder beidem. Kostenlos für jeden Server.",
    "welcome.loading": "Willkommens-Einstellungen werden geladen…",
    "welcome.on": "An",
    "welcome.off": "Aus",
    "welcome.modeBoth": "Text + Bild",
    "welcome.modeText": "Nur Text",
    "welcome.modeImage": "Nur Bild",
    "welcome.readOnly": "Zum Ändern anmelden",
    "welcome.needServer": "Wähle einen Server aus, um Willkommensnachrichten zu verwalten.",
    "welcome.loadError": "Willkommens-Einstellungen konnten nicht geladen werden: {msg}",
    "welcome.retry": "Erneut versuchen",
    "welcome.enabled": "Willkommenssystem",
    "welcome.enabledDesc": "Sendet eine Begrüßung, wenn ein Mitglied dem Server beitritt.",
    "welcome.channel": "Willkommenskanal",
    "welcome.chooseChannel": "Kanal wählen…",
    "welcome.missingChannel": "Gelöschter Kanal ({id})",
    "welcome.noChannels": "Noch keine Textkanäle auf diesem Server.",
    "welcome.statusSection": "Willkommenssystem",
    "welcome.textSection": "Textnachricht",
    "welcome.messageEnabled": "Textnachricht senden",
    "welcome.messageEnabledDesc": "Postet eine Begrüßung im Willkommenskanal.",
    "welcome.messageLabel": "Nachricht",
    "welcome.messageHint": "Variablen: {user} Name, {username} Benutzername, {mention} Erwähnung, {server}, {count} Mitglieder, {id}.",
    "welcome.mention": "Neues Mitglied erwähnen",
    "welcome.mentionDesc": "Einschalten, um das Mitglied zu pingen. Aus = {mention} zeigt nur @Name ohne Benachrichtigung.",
    "welcome.mentionOffNote": "Schalte die Textnachricht ein, um die Erwähnung zu nutzen.",
    "welcome.imageSection": "Willkommensbild",
    "welcome.imageEnabled": "Willkommensbild senden",
    "welcome.imageEnabledDesc": "Erstellt eine Karte mit dem Avatar des Mitglieds.",
    "welcome.showUsername": "Benutzernamen auf dem Bild zeigen",
    "welcome.showUsernameDesc": "Aus = das Bild zeigt den Servernamen statt des Mitgliedsnamens.",
    "welcome.imageTitle": "Bildtitel",
    "welcome.imageTitleHint": "Kleine Überschrift oben auf der Karte.",
    "welcome.imageColor": "Akzentfarbe",
    "welcome.imageFallback": "Fehlt Avatar oder Name, wird ein Standard-Avatar benutzt.",
    "welcome.bgSection": "Hintergrundbild",
    "welcome.bgHint": "Nutze den Standard-Hintergrund oder lade ein eigenes Bild hoch. PNG, JPG oder WebP, max. 5 MB. Der Standard bleibt verfügbar.",
    "welcome.bgDefault": "Standard-Hintergrund",
    "welcome.bgCustom": "Eigenes Bild",
    "welcome.bgRestore": "Standard wiederherstellen",
    "welcome.bgUpload": "Bild hochladen",
    "welcome.bgReplace": "Bild ersetzen",
    "welcome.bgUploading": "Bild wird hochgeladen…",
    "welcome.bgUploaded": "Hintergrundbild gespeichert.",
    "welcome.bgUploadError": "Hochladen fehlgeschlagen: {msg}",
    "welcome.bgTypeError": "Wähle ein PNG-, JPG- oder WebP-Bild.",
    "welcome.bgSizeError": "Bild ist zu groß. Nutze ein Bild bis 5 MB.",
    "welcome.bgPreviewLabel": "Vorschau des eigenen Hintergrunds",
    "welcome.bgNone": "Noch kein eigenes Hintergrundbild hochgeladen.",
    "welcome.save": "Willkommens-Einstellungen speichern",
    "welcome.saving": "Speichern…",
    "welcome.saved": "Willkommens-Einstellungen gespeichert.",
    "welcome.saveError": "Speichern fehlgeschlagen: {msg}",
    "welcome.previewTitle": "Vorschau",
    "welcome.previewDesc": "Beispielmitglied mit den aktuellen Werten. Wird erst mit Speichern gesichert.",
    "welcome.previewTextLabel": "Textnachricht",
    "welcome.previewImageLabel": "Willkommensbild",
    "welcome.previewTextOff": "Textnachricht ist aus. Nur das Bild wird gesendet.",
    "welcome.previewImageOff": "Willkommensbild ist aus. Nur die Textnachricht wird gesendet.",
    "welcome.previewLoading": "Vorschau wird erstellt…",
    "welcome.previewError": "Vorschau fehlgeschlagen: {msg}",
    "welcome.previewRefresh": "Vorschau aktualisieren",
    "welcome.previewEmpty": "Schalte Text oder Bild ein, bevor du speicherst.",
    "nav.leveling": "Leveling",
    "tab.leveling.title": "Leveling",
    "tab.leveling.sub": "XP, Level, Level-up-Nachrichten und Belohnungsrollen.",
    "quick.leveling": "Leveling",
    "quick.levelingSub": "XP, Level, Level-up-Nachrichten und Belohnungsrollen.",
    "glance.leveling": "Leveling",
    "leveling.kicker": "Mitglieder-Fortschritt",
    "leveling.intro": "Gib XP für Nachrichten, setze Level-up-Nachrichten und Belohnungsrollen. Kostenlos für jeden Server.",
    "leveling.loading": "Leveling-Einstellungen werden geladen…",
    "leveling.on": "An",
    "leveling.off": "Aus",
    "leveling.rewardsBadge": "{n} Belohnungsrolle(n)",
    "leveling.readOnly": "Zum Ändern anmelden",
    "leveling.needServer": "Wähle einen Server, um Leveling zu verwalten.",
    "leveling.loadError": "Leveling-Einstellungen konnten nicht geladen werden: {msg}",
    "leveling.retry": "Erneut versuchen",
    "leveling.enabled": "Leveling-System",
    "leveling.enabledDesc": "Gibt XP für Nachrichten und zeigt Level, /rank und /leaderboard.",
    "leveling.xpSection": "XP-Regeln",
    "leveling.xpMin": "Min. XP pro Nachricht",
    "leveling.xpMax": "Max. XP pro Nachricht",
    "leveling.cooldown": "Cooldown (Sekunden)",
    "leveling.cooldownHint": "0 = keine Wartezeit zwischen Nachrichten",
    "leveling.antiSpam": "Spam-Schutz",
    "leveling.antiSpamDesc": "Mitglieder, die zu viele Nachrichten in kurzer Zeit senden, bekommen dafür kein XP.",
    "leveling.spamWindow": "Spam-Fenster (Sekunden)",
    "leveling.spamMax": "Max. Nachrichten im Fenster",
    "leveling.levelupSection": "Level-up-Nachricht",
    "leveling.levelupEnabled": "Level-up-Nachricht senden",
    "leveling.levelupEnabledDesc": "Sendet eine Nachricht, wenn ein Mitglied ein neues Level erreicht.",
    "leveling.levelupChannel": "Kanal",
    "leveling.sameChannel": "Gleicher Kanal wie die Nachricht",
    "leveling.levelupMessage": "Nachricht",
    "leveling.levelupMessageHint": "Variablen: {user} Erwähnung, {username}, {level}, {server}, {xp}.",
    "leveling.exemptSection": "Ausnahmen",
    "leveling.exemptChannels": "Kanäle ohne XP",
    "leveling.exemptRoles": "Rollen ohne XP",
    "leveling.noChannels": "Noch keine Textkanäle auf diesem Server.",
    "leveling.noRoles": "Noch keine Rollen auf diesem Server.",
    "leveling.missingChannel": "Gelöschter Kanal ({id})",
    "leveling.missingRole": "Gelöschte Rolle ({id})",
    "leveling.rewardsSection": "Level-Belohnungen",
    "leveling.rewardsDesc": "Gibt eine Rolle, wenn ein Mitglied ein Level erreicht. Die Bot-Rolle muss darüber stehen.",
    "leveling.rewardLevel": "Level",
    "leveling.rewardRole": "Rolle",
    "leveling.addReward": "Belohnung hinzufügen",
    "leveling.noRewards": "Noch keine Belohnungsrollen.",
    "leveling.remove": "Entfernen",
    "leveling.save": "Leveling-Einstellungen speichern",
    "leveling.saving": "Speichern…",
    "leveling.saved": "Leveling-Einstellungen gespeichert.",
    "leveling.saveError": "Speichern fehlgeschlagen: {msg}",
    "leveling.errorRewardRole": "Wähle für jede Level-Belohnung eine Rolle.",
    "leveling.errorRewardLevel": "Das Belohnungslevel muss zwischen 1 und 1000 liegen.",
    "leveling.errorRewardDup": "Pro Level ist nur eine Belohnungsrolle erlaubt.",
    "leveling.errorNumbers": "Prüfe die Zahlen: Max. XP muss mindestens Min. XP sein.",
    "leveling.boardTitle": "Bestenliste",
    "leveling.boardDesc": "Top-Mitglieder nach XP. Der Fortschritt bleibt pro Server gespeichert und überlebt Bot-Neustarts.",
    "leveling.boardRefresh": "Aktualisieren",
    "leveling.boardLoading": "Bestenliste wird geladen…",
    "leveling.boardError": "Bestenliste konnte nicht geladen werden: {msg}",
    "leveling.boardEmpty": "Noch keine XP. Mitglieder verdienen XP, wenn sie Nachrichten senden.",
    "leveling.boardMembers": "Mitglieder mit XP: {n}",
    "leveling.colRank": "Rang",
    "leveling.colMember": "Mitglied",
    "leveling.colLevel": "Level",
    "leveling.colXp": "XP",
    "leveling.colMessages": "Nachrichten",
    "leveling.member": "Benutzer {id}",
    "leveling.xpValue": "{xp} XP",
    "leveling.levelValue": "Lv {level}",
    "leveling.messagesValue": "{n} Nachrichten",
    "glance.none": "Nicht gesetzt",
    "glance.automodN": "{n} von {t} an",
    "glance.logsN": "{n} Ereignisse an",
    "glance.ticketsN": "{n} offen · {c} Kategorien",
    "glance.commandsN": "{n} von {t} an",
    "overview.recent": "Zuletzt geändert",
    "recent.empty": "Noch keine Änderungen in dieser Sitzung.",
    "guilds.title": "Deine Discord-Server",
    "guilds.sync": "Slash-Befehle synchronisieren",
    "guilds.loading": "Wird geladen…",
    "guilds.loadError": "Dein Discord-Konto konnte nicht geladen werden.",
    "guilds.loginPrompt": "Mit Discord anmelden, um deine Server zu sehen",
    "guilds.loginHint": "Du kannst DevBot ohne Anmeldung per Discord OAuth2 hinzufügen. Melde dich an, um Einstellungen zu ändern.",
    "guilds.noManage": "Du hast in keinem Server Administrator- oder Server-verwalten-Rechte.",
    "guilds.botIn": "Bot ist drin",
    "guilds.addBot": "DevBot hinzufügen",
    "guilds.needPerm": "Server verwalten nötig",
    "general.autoRole": "Auto-Rolle",
    "general.newMembers": "Neue Mitglieder",
    "general.autoRoleDesc": "Gib diese Rolle jedem Mitglied, das dem Server beitritt.",
    "general.role": "Rolle",
    "general.noAutoRole": "Keine Auto-Rolle",
    "general.autoRoleHint": "Der Bot braucht das Recht Rolle verwalten. Setze die Bot-Rolle über die gewählte Rolle.",
    "general.saveAutoRole": "Auto-Rolle speichern",
    "general.language": "Bot-Sprache",
    "general.languages3": "3 Sprachen",
    "general.languageDesc": "Wähle die Sprache für Bot und Dashboard im gewählten Server.",
    "general.langHint": "Die Änderung gilt sofort für Bot-Antworten und dieses Dashboard.",
    "general.savedRole": "Auto-Rolle gespeichert.",
    "general.removedRole": "Auto-Rolle entfernt.",
    "lang.enSub": "Englisch",
    "lang.arSub": "Arabisch",
    "lang.deSub": "Deutsch",
    "cmds.searchGeneral": "Befehle suchen…",
    "cmds.searchMod": "Moderationsbefehle suchen…",
    "cmds.noMatch": "Keine Befehle passen zum Filter.",
    "cmds.noCommands": "Keine Befehle geladen.",
    "cmds.loginLoad": "Mit Discord anmelden, um Befehle zu laden.",
    "filter.all": "Alle",
    "filter.enabled": "Aktiv",
    "filter.disabled": "Deaktiviert",
    "filter.admin": "Nur Admin",
    "msg.loginNeeded": "Melde dich mit Discord an, um Einstellungen zu ändern.",
    "msg.pickServer": "Wähle zuerst einen Server.",
    "am.intro": "Discord AutoMod schützt diesen Server auch, wenn der Bot offline ist. Aktiviere einen Filter und öffne ihn, um Einstellungen zu ändern.",
    "am.loading": "Wird geladen…",
    "am.activeN": "{n} aktiv",
    "am.selectServer": "Wähle zuerst einen Server.",
    "am.loginNeeded": "Mit Discord anmelden, um AutoMod-Regeln zu verwalten.",
    "am.loginToChange": "Mit Discord anmelden, um Einstellungen zu ändern.",
    "am.toggleTitle": "Filter ein-/ausschalten",
    "am.expand": "Einstellungen öffnen",
    "am.badwords.name": "Schimpfwort-Erkennung",
    "am.badwords.desc": "Erkennt und behandelt Nachrichten mit bestimmten Schimpfwörtern oder Phrasen",
    "am.spam.name": "Spam-Erkennung",
    "am.spam.desc": "Erkennt und behandelt Spam-Nachrichten nach Häufigkeit und Inhalt",
    "am.links.name": "Link-Filter",
    "am.links.desc": "Filtert Nachrichten mit Links, mit Option für erlaubte Domains",
    "am.mentions.name": "Mention-Spam",
    "am.mentions.desc": "Erkennt Nachrichten, die andere Nutzer übermäßig erwähnen",
    "am.caps.name": "Großschreibung-Erkennung",
    "am.caps.desc": "Erkennt Nachrichten mit übermäßig vielen Großbuchstaben",
    "am.invites.name": "Discord-Einladungs-Filter",
    "am.invites.desc": "Erkennt Nachrichten mit Einladungslinks zu Discord-Servern",
    "am.keywords": "Blockierte Wörter",
    "am.addKeyword": "Wort eingeben, dann Enter",
    "am.allowed": "Erlaubte Wörter",
    "am.links.allow": "Erlaubte Domains",
    "am.addDomain": "Domain eingeben, dann Enter",
    "am.exemptChannels": "Ausgenommene Kanäle",
    "am.exemptRoles": "Ausgenommene Rollen",
    "am.exemptChannelsHint": "Regeln ignorieren Nachrichten in diesen Kanälen.",
    "am.exemptRolesHint": "Regeln ignorieren Mitglieder mit diesen Rollen.",
    "am.chooseChannels": "Kanäle wählen",
    "am.chooseRoles": "Rollen wählen",
    "am.searchChannels": "Kanäle suchen…",
    "am.searchRoles": "Rollen suchen…",
    "am.pickedN": "{n} ausgewählt",
    "am.noExemptChannels": "Keine ausgenommenen Kanäle.",
    "am.noExemptRoles": "Keine ausgenommenen Rollen.",
    "am.channelGone": "Gelöschter Kanal ({id})",
    "am.roleGone": "Gelöschte Rolle ({id})",
    "am.noMatch": "Keine Treffer.",
    "am.noChannels": "Keine Textkanäle in diesem Server gefunden.",
    "am.noRoles": "Keine Rollen in diesem Server gefunden.",
    "am.dirLoading": "Kanäle und Rollen des Servers werden geladen…",
    "am.dirError": "Serverdaten konnten nicht geladen werden: {msg}",
    "am.retry": "Erneut versuchen",
    "am.saving": "Speichern…",
    "am.saveOk": "Gespeichert.",
    "am.saveFailed": "Speichern fehlgeschlagen.",
    "am.loadError": "AutoMod-Regeln konnten nicht geladen werden: {msg}",
    "am.actions": "Aktionen",
    "am.block": "Nachricht blockieren",
    "am.alert": "Benachrichtigung an Kanal senden",
    "am.logChannel": "Log-Kanal",
    "am.noAlert": "Kein Alarm-Kanal",
    "am.timeout": "Mitglied stummschalten (Timeout)",
    "am.timeoutDuration": "Timeout-Dauer",
    "am.minutes": "Minuten (0 = aus)",
    "am.limit": "Mention-Limit",
    "am.raid": "Mention-Raids blockieren",
    "am.spamNote": "Discord blockiert schnelle Wiederholungen automatisch. Discord erlaubt keinen Timeout bei Spam-Regeln, daher setzt DevBot den Timeout unten. 0 schaltet ihn aus.",
    "am.spamMax": "Max. Nachrichten im Fenster",
    "am.spamWindow": "Zeitfenster (Sekunden)",
    "am.saved": "gespeichert",
    "am.enabled": "aktiviert",
    "am.disabled": "deaktiviert",
    "am.err.keywords": "Füge zuerst mindestens ein Wort hinzu.",
    "am.err.mention": "Mention-Limit muss zwischen 1 und 75 liegen.",
    "am.other": "Andere Regeln in diesem Server",
    "am.delete": "Löschen",
    "am.deleteConfirm": "Diese AutoMod-Regel löschen?",
    "am.deleted": "Regel gelöscht.",
    "logs.kicker": "Ereignisstrom",
    "logs.intro": "Aktiviere die Ereignisse, die du verfolgen willst. Wähle für jedes einen Kanal und eine Farbe und speichere.",
    "logs.search": "Protokollereignisse suchen…",
    "logs.loading": "Protokolleinstellungen werden geladen…",
    "logs.saved": "gespeichert",
    "logs.save": "Speichern",
    "logs.saving": "Speichere…",
    "logs.unsaved": "Ungespeicherte Änderungen",
    "logs.activeN": "{n} aktiv",
    "logs.channelN": "{n} Kanal/Kanäle",
    "logs.channel": "Kanal",
    "logs.noChannel": "Kein Kanal gewählt",
    "logs.color": "Hex-Farbe",
    "logs.pickColor": "Farbe wählen",
    "logs.badColor": "Gib eine Hex-Farbe wie #5865F2 ein.",
    "logs.selectServer": "Wähle zuerst einen Server.",
    "logs.loginNeeded": "Mit Discord anmelden, um Protokolleinstellungen zu ändern.",
    "logs.readOnlyShort": "Nur lesen",
    "logs.empty": "Keine Protokollereignisse passen zum Filter.",
    "logs.group.members": "Mitglieder",
    "logs.group.roles": "Rollen & Server",
    "logs.group.messages": "Nachrichten",
    "logs.group.channels": "Kanäle & Threads",
    "logs.group.voice": "Voice",
    "logs.member_banned.name": "Mitglied gebannt",
    "logs.member_banned.desc": "Ein Mitglied wird vom Server gebannt",
    "logs.member_timeout.name": "Mitglied im Timeout",
    "logs.member_timeout.desc": "Ein Mitglied bekommt oder verliert ein Timeout",
    "logs.member_kicked.name": "Mitglied gekickt",
    "logs.member_kicked.desc": "Ein Mitglied wird vom Server gekickt",
    "logs.member_unbanned.name": "Bann aufgehoben",
    "logs.member_unbanned.desc": "Ein gebanntes Mitglied wird entbannt",
    "logs.member_joined.name": "Mitglied beigetreten",
    "logs.member_joined.desc": "Ein neues Mitglied tritt dem Server bei",
    "logs.member_left.name": "Mitglied verlassen",
    "logs.member_left.desc": "Ein Mitglied verlässt den Server",
    "logs.nickname_changed.name": "Spitzname geändert",
    "logs.nickname_changed.desc": "Ein Spitzname wird geändert",
    "logs.role_given.name": "Rolle gegeben",
    "logs.role_given.desc": "Rollen werden einem Mitglied hinzugefügt",
    "logs.role_removed.name": "Rolle entfernt",
    "logs.role_removed.desc": "Rollen werden einem Mitglied entfernt",
    "logs.role_created.name": "Rolle erstellt",
    "logs.role_created.desc": "Eine neue Rolle wird erstellt",
    "logs.role_updated.name": "Rolle bearbeitet",
    "logs.role_updated.desc": "Name, Farbe oder Rechte einer Rolle ändern sich",
    "logs.role_deleted.name": "Rolle gelöscht",
    "logs.role_deleted.desc": "Eine Rolle wird gelöscht",
    "logs.server_updated.name": "Server bearbeitet",
    "logs.server_updated.desc": "Name, Icon oder Einstellungen des Servers ändern sich",
    "logs.emojis_updated.name": "Emojis bearbeitet",
    "logs.emojis_updated.desc": "Ein Emoji wird hinzugefügt, umbenannt oder gelöscht",
    "logs.stickers_updated.name": "Sticker bearbeitet",
    "logs.stickers_updated.desc": "Ein Sticker wird hinzugefügt, geändert oder gelöscht",
    "logs.server_invites.name": "Server-Einladungen",
    "logs.server_invites.desc": "Eine Einladung wird erstellt oder gelöscht",
    "logs.message_deleted.name": "Nachricht gelöscht",
    "logs.message_deleted.desc": "Eine einzelne Nachricht wird gelöscht",
    "logs.messages_deleted.name": "Nachrichten gelöscht",
    "logs.messages_deleted.desc": "Nachrichten werden massenhaft gelöscht",
    "logs.message_edited.name": "Nachricht bearbeitet",
    "logs.message_edited.desc": "Eine Nachricht wird bearbeitet",
    "logs.channel_created.name": "Kanal erstellt",
    "logs.channel_created.desc": "Ein Kanal wird erstellt",
    "logs.channel_updated.name": "Kanal bearbeitet",
    "logs.channel_updated.desc": "Name oder Einstellung eines Kanals ändert sich",
    "logs.channel_deleted.name": "Kanal gelöscht",
    "logs.channel_deleted.desc": "Ein Kanal wird gelöscht",
    "logs.thread_created.name": "Thread erstellt",
    "logs.thread_created.desc": "Ein Thread wird erstellt",
    "logs.thread_updated.name": "Thread bearbeitet",
    "logs.thread_updated.desc": "Ein Thread wird umbenannt, gesperrt oder archiviert",
    "logs.thread_deleted.name": "Thread gelöscht",
    "logs.thread_deleted.desc": "Ein Thread wird gelöscht",
    "logs.channel_permissions.name": "Kanalrechte",
    "logs.channel_permissions.desc": "Kanalberechtigungen ändern sich",
    "logs.voice_joined.name": "Voice beigetreten",
    "logs.voice_joined.desc": "Ein Mitglied betritt einen Sprachkanal",
    "logs.voice_left.name": "Voice verlassen",
    "logs.voice_left.desc": "Ein Mitglied verlässt einen Sprachkanal",
    "logs.voice_move.name": "Voice verschoben",
    "logs.voice_move.desc": "Ein Moderator verschiebt ein Mitglied",
    "logs.voice_disconnect.name": "Voice getrennt",
    "logs.voice_disconnect.desc": "Ein Moderator trennt ein Mitglied",
    "logs.voice_switched.name": "Voice gewechselt",
    "logs.voice_switched.desc": "Ein Mitglied wechselt den Sprachkanal",
    "logs.voice_state.name": "Voice-Status",
    "logs.voice_state.desc": "Stumm, Taub oder Stream-Status ändert sich",
    "nav.applications": "Bewerbungen",
    "tab.applications.title": "Team-Bewerbungen",
    "tab.applications.sub": "Formular erstellen, Panel veröffentlichen und Anfragen prüfen.",
    "quick.applications": "Team-Bewerbungen",
    "quick.applicationsSub": "Fragen, Panel, Prüfkanal und Rollen-Belohnungen.",
    "glance.applications": "Bewerbungen",
    "applications.kicker": "Team",
    "applications.intro": "Bewerbungsformular erstellen, Panel veröffentlichen, Anfragen in einem Kanal prüfen und Rollen bei Annahme oder Ablehnung vergeben. Kostenlos für jeden Server.",
    "applications.loading": "Bewerbungseinstellungen werden geladen…",
    "applications.readOnly": "Nur lesen",
    "applications.needServer": "Wähle einen Server, um Bewerbungen zu verwalten.",
    "applications.loadError": "Bewerbungseinstellungen konnten nicht geladen werden: {msg}",
    "applications.retry": "Erneut versuchen",
    "applications.loginNeeded": "Melde dich mit Discord an, um Bewerbungseinstellungen zu ändern.",
    "applications.pickServer": "Wähle zuerst einen Server.",
    "applications.badgeQuestions": "{n} Fragen",
    "applications.badgePending": "{n} offen",
    "applications.panel.title": "Bewerbungspanel",
    "applications.panel.desc": "Wähle einen Kanal und veröffentliche ein Panel. Der Button öffnet das aktuelle Formular Schritt für Schritt in Discord.",
    "applications.panel.channel": "Panel-Kanal",
    "applications.panel.chooseChannel": "Kanal wählen",
    "applications.panel.channelHint": "Der Bot braucht Nachrichten senden und Links einbetten in diesem Kanal.",
    "applications.panel.panelTitle": "Panel-Titel",
    "applications.panel.panelDescription": "Panel-Beschreibung",
    "applications.panel.buttonLabel": "Button-Text",
    "applications.panel.color": "Panel-Farbe",
    "applications.panel.published": "Veröffentlicht",
    "applications.panel.notPublished": "Nicht veröffentlicht",
    "applications.panel.publish": "Panel veröffentlichen",
    "applications.panel.republish": "Erneut veröffentlichen",
    "applications.panel.publishing": "Wird veröffentlicht…",
    "applications.panel.publishedMsg": "Bewerbungspanel veröffentlicht.",
    "applications.panel.needChannel": "Wähle einen Kanal für das Panel.",
    "applications.panel.needQuestions": "Füge vor dem Veröffentlichen mindestens eine Frage hinzu.",
    "applications.panel.needReview": "Wähle zuerst einen Prüfkanal.",
    "applications.review.title": "Prüfung und Entscheidungen",
    "applications.review.desc": "Anfragen gehen in den Prüfkanal. Prüfrollen, der Besitzer und Administratoren können dort annehmen oder ablehnen.",
    "applications.review.channel": "Prüfkanal",
    "applications.review.chooseChannel": "Prüfkanal wählen",
    "applications.review.channelHint": "Neue Bewerbungen und Antworten werden hierher gesendet.",
    "applications.review.reviewerRoles": "Prüfrollen",
    "applications.review.reviewerRolesHint": "Mitglieder mit diesen Rollen können Anfragen prüfen und annehmen oder ablehnen.",
    "applications.review.acceptRoles": "Rollen bei Annahme",
    "applications.review.acceptRolesHint": "Werden bei Annahme vergeben. Wähle eine oder mehrere Rollen.",
    "applications.review.rejectRoles": "Rollen bei Ablehnung",
    "applications.review.rejectRolesHint": "Werden bei Ablehnung vergeben. Wähle eine oder mehrere Rollen.",
    "applications.review.acceptMessage": "Annahme-Nachricht (Direktnachricht)",
    "applications.review.acceptMessageHint": "Wird nach der Annahme an den Bewerber gesendet.",
    "applications.review.rejectMessage": "Ablehnungs-Nachricht (Direktnachricht)",
    "applications.review.rejectMessageHint": "Wird nach der Ablehnung an den Bewerber gesendet.",
    "applications.review.variablesHint": "Variablen: {user}, {username}, {server}, {decision}, {application}, {reviewer}.",
    "applications.review.rolesEmpty": "Keine Rollen für diesen Server geladen.",
    "applications.review.roleMissing": "Gelöschte Rolle ({id})",
    "applications.review.save": "Prüfeinstellungen speichern",
    "applications.review.saving": "Wird gespeichert…",
    "applications.review.saved": "Bewerbungseinstellungen gespeichert.",
    "applications.q.title": "Formularfragen",
    "applications.q.desc": "Füge beliebig viele Fragen hinzu und schreibe Fragen so lang du willst. Antworten erlauben bis zu 4000 Zeichen, das Maximum von Discord. Discord zeigt 5 Fragen pro Schritt, daher öffnen sich längere Formulare in Schritten.",
    "applications.q.label": "Frage",
    "applications.q.labelPh": "Frage schreiben (bis 2000 Zeichen)",
    "applications.q.help": "Hilfetext",
    "applications.q.helpPh": "Optionaler Hinweis unter der Frage (bis 100 Zeichen)",

    "applications.q.required": "Pflicht",
    "applications.q.optional": "Optional",
    "applications.q.add": "Frage hinzufügen",
    "applications.q.adding": "Wird hinzugefügt…",
    "applications.q.save": "Frage speichern",
    "applications.q.saved": "Frage gespeichert.",
    "applications.q.deleted": "Frage gelöscht.",
    "applications.q.delete": "Löschen",
    "applications.q.confirmDelete": "Diese Frage löschen? Gespeicherte Bewerbungen behalten ihre Antworten.",
    "applications.q.needLabel": "Fragetext ist erforderlich.",
    "applications.q.moveUp": "Nach oben",
    "applications.q.moveDown": "Nach unten",
    "applications.q.reordered": "Fragenreihenfolge gespeichert.",
    "applications.q.empty": "Noch keine Fragen. Füge oben die erste Frage hinzu.",
    "applications.q.limitNote": "Discord zeigt im Formular nur die ersten 45 Zeichen der Frage und bis zu 100 Zeichen Hilfetext. Die ganze Frage erscheint im Prüfkanal und hier.",
    "applications.list.title": "Eingereichte Bewerbungen",
    "applications.list.desc": "Gespeicherte Anfragen für diesen Server. Annahme oder Ablehnung erfolgt im Prüfkanal in Discord.",
    "applications.list.empty": "Noch keine Bewerbungen.",
    "applications.list.submitted": "Eingereicht",
    "applications.list.reviewer": "Geprüft von",
    "applications.list.rolesApplied": "{n} Rolle(n) vergeben",
    "applications.list.roleError": "Rollenfehler",
    "applications.list.dmSent": "Ergebnis per Direktnachricht gesendet",
    "applications.list.dmFailed": "Direktnachricht fehlgeschlagen",
    "applications.list.dmNone": "Keine Direktnachricht",
    "applications.list.answers": "Antworten",
    "applications.list.noAnswers": "Keine Antworten gespeichert.",
    "applications.list.unreviewed": "Noch nicht geprüft",
    "nav.autoReply": "Auto-Antwort",
    "tab.autoReply.title": "Auto-Antwort",
    "tab.autoReply.sub": "Beantworte passende Nachrichten automatisch mit eigenen Regeln.",
    "quick.autoReply": "Auto-Antwort",
    "quick.autoReplySub": "Automatische Antworten auf Stichwörter, als Text oder Embed.",
    "glance.autoReply": "Auto-Antwort",
    "glance.autoReplyN": "{n}/{t} aktiv",
    "autoReply.kicker": "Automatische Antworten",
    "autoReply.intro": "Erstelle Regeln, die Nachrichten von Mitgliedern für dich beantworten. Wähle Trefferart, Antwort, Orte und Pause. Kostenlos für jeden Server.",
    "autoReply.loading": "Auto-Antwort-Regeln werden geladen…",
    "autoReply.readOnly": "Anmelden, um Einstellungen zu ändern",
    "autoReply.needServer": "Wähle einen Server, um Auto-Antwort-Regeln zu verwalten.",
    "autoReply.loadError": "Auto-Antwort-Regeln konnten nicht geladen werden: {msg}",
    "autoReply.retry": "Erneut versuchen",
    "autoReply.pickServer": "Wähle zuerst einen Server.",
    "autoReply.badge": "{n} Regel(n)",
    "autoReply.addRule": "Regel hinzufügen",
    "autoReply.searchPh": "Regeln, Stichwörter oder Antworten suchen…",
    "autoReply.empty": "Noch keine Auto-Antwort-Regeln. Füge die erste Regel hinzu.",
    "autoReply.emptyFiltered": "Keine Regeln passen zu Suche oder Filter.",
    "autoReply.saved": "Auto-Antwort-Regel gespeichert.",
    "autoReply.deleted": "Auto-Antwort-Regel gelöscht.",
    "autoReply.enabled": "Regel \"{name}\" ist aktiv.",
    "autoReply.disabled": "Regel \"{name}\" ist aus.",
    "autoReply.confirmDelete": "Regel \"{name}\" löschen? Das kann nicht rückgängig gemacht werden.",
    "autoReply.saveFailed": "Die Regel konnte nicht gespeichert werden. Versuche es erneut.",
    "autoReply.variablesHint": "Variablen: {vars}",
    "autoReply.embedTitle": "Embed-Titel",
    "autoReply.embedTitlePh": "Optionaler kurzer Titel",
    "autoReply.embedDesc": "Embed-Beschreibung",
    "autoReply.embedColor": "Embed-Farbe",
    "autoReply.textLabel": "Antworttext",
    "autoReply.textPh": "Antworttext eingeben…",
    "autoReply.replyN": "Antwort {n}",
    "autoReply.addResponse": "+ Antwort hinzufügen",
    "autoReply.removeResponse": "Entfernen",
    "autoReply.typeText": "Text",
    "autoReply.typeEmbed": "Embed",
    "autoReply.match.exact": "Genaue Nachricht",
    "autoReply.match.contains": "Nachricht enthält",
    "autoReply.match.starts_with": "Nachricht beginnt mit",
    "autoReply.mode.fixed": "Nur erste Antwort",
    "autoReply.mode.random": "Zufällige Antwort",
    "autoReply.scope.all": "Alle",
    "autoReply.scope.only": "Nur diese",
    "autoReply.scope.exclude": "Alle außer diesen",
    "autoReply.scope.onlyN": "Nur {n} ausgewählt",
    "autoReply.scope.exceptN": "Außer {n}",
    "autoReply.cooldownScope.rule": "Der ganze Server",
    "autoReply.cooldownScope.user": "Jedes Mitglied einzeln",
    "autoReply.missingItem": "Entfernt ({id})",
    "autoReply.noneLoaded": "Noch keine Einträge geladen",
    "autoReply.editor.titleNew": "Neue Regel",
    "autoReply.editor.titleEdit": "Regel bearbeiten",
    "autoReply.editor.badgeNew": "Neu",
    "autoReply.editor.badgeEdit": "Bearbeiten",
    "autoReply.editor.name": "Regelname",
    "autoReply.editor.namePh": "Beispiel: Begrüßung",
    "autoReply.editor.nameHint": "Optional. Hilft dir, die Regel in der Liste zu finden.",
    "autoReply.editor.enabled": "Regel ist aktiv",
    "autoReply.editor.enabledDesc": "Schalte sie aus, um die Regel ohne Antworten zu behalten.",
    "autoReply.editor.match": "Trefferart",
    "autoReply.editor.matchHint": "So vergleicht DevBot eine Nachricht mit den Stichwörtern unten.",
    "autoReply.editor.ignoreCase": "Groß- und Kleinschreibung ignorieren",
    "autoReply.editor.ignoreCaseDesc": "Wenn an, passen Hallo und hallo zum selben Stichwort.",
    "autoReply.editor.triggers": "Stichwörter",
    "autoReply.editor.triggersPh": "Ein Stichwort pro Zeile",
    "autoReply.editor.triggersHint": "Ein Stichwort pro Zeile, bis zu 10. Die Regel antwortet bei jedem Treffer.",
    "autoReply.editor.responseMode": "Antwortwahl",
    "autoReply.editor.responseModeHint": "Sende immer die erste Antwort oder wähle eine Antwort zufällig.",
    "autoReply.editor.responses": "Antworten",
    "autoReply.editor.noResponses": "Noch keine Antworten. Füge unten eine hinzu.",
    "autoReply.editor.cooldown": "Pause (Sekunden)",
    "autoReply.editor.cooldownHint": "0 bedeutet keine Pause. Mitglieder warten so lange, bis die Regel wieder antwortet.",
    "autoReply.editor.cooldownScope": "Pause gilt für",
    "autoReply.editor.cooldownScopeHint": "Der ganze Server teilt die Pause, oder jedes Mitglied wartet einzeln.",
    "autoReply.editor.stopAfterMatch": "Eine Antwort pro Nachricht",
    "autoReply.editor.stopAfterMatchDesc": "Wenn an, stoppt DevBot nach dieser Regel und überspringt andere passende Regeln.",
    "autoReply.editor.ignoreBots": "Bot-Nachrichten ignorieren",
    "autoReply.editor.ignoreBotsDesc": "Wenn an, lösen Nachrichten von Bots diese Regel nicht aus.",
    "autoReply.editor.ignoreWebhooks": "Webhook-Nachrichten ignorieren",
    "autoReply.editor.ignoreWebhooksDesc": "Wenn an, lösen Nachrichten von Webhooks diese Regel nicht aus.",
    "autoReply.editor.channels": "Kanäle",
    "autoReply.editor.channelsHint": "Alle Kanäle, nur die gewählten oder alle außer ihnen. Halte Strg für mehrere.",
    "autoReply.editor.roles": "Rollen",
    "autoReply.editor.rolesHint": "Alle Mitglieder, nur Mitglieder mit einer gewählten Rolle oder ohne sie. Halte Strg für mehrere.",
    "autoReply.editor.save": "Regel speichern",
    "autoReply.editor.cancel": "Abbrechen",
    "autoReply.editor.saving": "Speichern…",
    "autoReply.card.on": "An",
    "autoReply.card.off": "Aus",
    "autoReply.card.replies": "{n} Antworten",
    "autoReply.card.edit": "Bearbeiten",
    "autoReply.card.enable": "Aktivieren",
    "autoReply.card.disable": "Deaktivieren",
    "autoReply.card.delete": "Löschen",
    "autoReply.card.cooldownRule": "Pause: {n}s für alle",
    "autoReply.card.cooldownUser": "Pause: {n}s pro Mitglied",
    "autoReply.card.noCooldown": "Keine Pause",
    "autoReply.card.ignoreCase": "Ignoriert Groß/Klein",
    "autoReply.card.caseSensitive": "Groß/Klein beachten",
    "autoReply.card.botsOn": "Auch Bots lösen diese Regel aus.",
    "autoReply.error.noTriggers": "Füge mindestens ein Stichwort hinzu.",
    "autoReply.error.noResponses": "Füge mindestens eine Antwort hinzu.",
    "autoReply.error.emptyResponse": "Fülle Antworttext oder Embed-Titel bzw. -Beschreibung aus.",
    "autoReply.intent.title": "Message-Content-Intent ist aus",
    "autoReply.intent.desc": "DevBot kann ohne den Message-Content-Intent keinen Nachrichtentext lesen. Regeln werden gespeichert, antworten aber nicht.",
    "autoReply.intent.step1": "Öffne das Discord Developer Portal und wähle die DevBot-App.",
    "autoReply.intent.step2": "Öffne Bot, scrolle zu Privileged Gateway Intents und aktiviere Message Content Intent.",
    "autoReply.intent.step3": "Speichere und starte den Bot neu.",
    "autoReply.intent.after": "Nach dem Neustart verschwindet diese Warnung und die Regeln funktionieren.",
    "autoReply.intent.unknown": "Der Bot ist offline. Das Panel kann den Message-Content-Intent erst nach der Verbindung prüfen.",
    "autoReply.form.titleNew": "Auto-Antwort erstellen",
    "autoReply.form.titleEdit": "Auto-Antwort bearbeiten",
    "autoReply.form.badgeNew": "Neu",
    "autoReply.form.badgeEdit": "Bearbeiten",
    "autoReply.form.trigger": "Auslöser *",
    "autoReply.form.triggerPh": "Stichwort oder Satz eingeben...",
    "autoReply.form.triggerHint": "DevBot antwortet, wenn eine Nachricht dieses Wort oder diesen Satz enthält. Groß- und Kleinschreibung spielt keine Rolle.",
    "autoReply.form.message": "Nachricht",
    "autoReply.form.messagePh": "Antwortnachricht eingeben...",
    "autoReply.form.mention": "Mitglied erwähnen",
    "autoReply.form.mentionDesc": "Erwähne das Mitglied, das die Auto-Antwort ausgelöst hat.",
    "autoReply.form.attachment": "Anhang",
    "autoReply.form.attachmentChoose": "Klicken, um ein Bild hochzuladen",
    "autoReply.form.attachmentReplace": "Klicken, um ein anderes Bild zu wählen",
    "autoReply.form.attachmentRemove": "Bild entfernen",
    "autoReply.form.attachmentHint": "Maximale Dateigröße: 5 MB. PNG, JPG, WebP oder GIF. Optional.",
    "autoReply.form.attachmentTooBig": "Das Bild ist zu groß. Nutze ein Bild bis 5 MB.",
    "autoReply.form.attachmentBad": "Wähle ein PNG-, JPG-, WebP- oder GIF-Bild.",
    "autoReply.form.embed": "Embed (optional)",
    "autoReply.form.embedHint": "Fülle Titel oder Beschreibung aus, um ein Embed mit der Nachricht zu senden.",
    "autoReply.form.enabledChannels": "Aktive Kanäle",
    "autoReply.form.enabledChannelsHint": "Leer lassen, um in allen Kanälen zu antworten.",
    "autoReply.form.allowedRoles": "Erlaubte Rollen",
    "autoReply.form.allowedRolesHint": "Leer lassen, um allen zu antworten.",
    "autoReply.form.everyone": "Alle",
    "autoReply.form.create": "Erstellen",
    "autoReply.form.save": "Speichern",
    "autoReply.form.cancel": "Abbrechen",
    "autoReply.error.needTrigger": "Füge ein Stichwort oder einen Satz hinzu.",
    "autoReply.error.needReply": "Füge eine Nachricht, ein Embed oder ein Bild hinzu.",
    "autoReply.card.embed": "Embed",
    "autoReply.card.image": "Bild",
    "autoReply.card.mention": "Erwähnung",
  },
};

function dt(key, params) {
  const dict = DASH_T[state.dashLang] || DASH_T.en;
  let text = dict[key] ?? DASH_T.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v));
  }
  return text;
}

function applyDashboardLanguage(lang, { persist = false } = {}) {
  const next = DASH_LANGS.includes(lang) ? lang : "en";
  state.dashLang = next;
  if (persist) localStorage.setItem("devbot_dash_lang", next);
  const root = $("app");
  if (root) {
    root.lang = next;
    root.dir = next === "ar" ? "rtl" : "ltr";
  }
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const val = dt(el.dataset.i18n);
    if (val !== el.dataset.i18n) el.textContent = val;
  });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
    const val = dt(el.dataset.i18nPh);
    if (val !== el.dataset.i18nPh) el.placeholder = val;
  });
  const meta = TAB_META[state.tab] || TAB_META.overview;
  $("pageTitle").textContent = dt(meta.titleKey);
  $("pageSubtitle").textContent = dt(meta.subKey);
  renderCommands();
  renderSettings();
  renderRecent();
  renderAutomod();
  renderLogs();
  renderTickets();
  renderLeveling();
  renderWelcome();
  renderApplications();
  renderAutoReply();
  renderOverview();
  renderMyGuilds();
  if (state.lastStatus) renderStatus(state.lastStatus);
}

/* ---------- Auto Mod (Discord built-in rules as feature cards) ---------- */

const AUTOMOD_PREFIX = "DevBot · ";
const AUTOMOD_LINK_REGEX = "(?:https?://|www\\.)\\S+";
const AUTOMOD_CAPS_REGEX = "\\b[A-Z]{2,}(?:[\\s,!?.:;'-]+[A-Z]{2,}){4,}\\b";
const AUTOMOD_INVITE_REGEX = "(?:discord\\.(?:gg|me)/|discord(?:app)?\\.com/invite/)[A-Za-z0-9-]+";

const AUTOMOD_FEATURES = [
  { key: "badwords", nameKey: "am.badwords.name", descKey: "am.badwords.desc", glyph: "⊘", triggerType: 1, keywords: true, allow: true },
  { key: "spam", nameKey: "am.spam.name", descKey: "am.spam.desc", glyph: "↯", triggerType: 3 },
  { key: "links", nameKey: "am.links.name", descKey: "am.links.desc", glyph: "↗", triggerType: 1, allow: true, allowKey: "am.links.allow", regex: AUTOMOD_LINK_REGEX },
  { key: "mentions", nameKey: "am.mentions.name", descKey: "am.mentions.desc", glyph: "@", triggerType: 5, mention: true },
  { key: "caps", nameKey: "am.caps.name", descKey: "am.caps.desc", glyph: "Aa", triggerType: 1, regex: AUTOMOD_CAPS_REGEX },
  { key: "invites", nameKey: "am.invites.name", descKey: "am.invites.desc", glyph: "✉\uFE0E", triggerType: 1, regex: AUTOMOD_INVITE_REGEX },
];

function defaultAutomodDraft() {
  return {
    enabled: false,
    keywords: [],
    allow: [],
    limit: 5,
    raid: false,
    exemptRoles: [],
    exemptChannels: [],
    alertChannel: "",
    timeoutMin: 0,
    spamMax: 5,
    spamWindow: 10,
    spamTimeout: 0,
  };
}

// Rules are stored in Discord with the English feature name, so the current dashboard language never changes which rule is matched.
function automodRuleName(feature) {
  return AUTOMOD_PREFIX + (DASH_T.en[feature.nameKey] || feature.key);
}

function automodRuleFor(key) {
  const feature = AUTOMOD_FEATURES.find((f) => f.key === key);
  if (!feature) return null;
  return (state.automod || []).find((r) => r.name === automodRuleName(feature)) || null;
}

function automodDraftFromRule(rule) {
  const meta = rule?.trigger_metadata || {};
  const actions = rule?.actions || [];
  const alert = actions.find((a) => a.type === 2);
  const timeout = actions.find((a) => a.type === 3);
  return {
    enabled: Boolean(rule?.enabled),
    keywords: [...(meta.keyword_filter || [])],
    allow: [...(meta.allow_list || [])],
    limit: meta.mention_total_limit ?? 5,
    raid: Boolean(meta.mention_raid_protection),
    exemptRoles: (rule?.exempt_roles || []).map(String),
    exemptChannels: (rule?.exempt_channels || []).map(String),
    alertChannel: alert?.metadata?.channel_id ? String(alert.metadata.channel_id) : "",
    timeoutMin: timeout?.metadata?.duration_seconds ? Math.round(timeout.metadata.duration_seconds / 60) : 0,
  };
}

// Keeps only IDs that still exist in the loaded server directory, so Discord does not reject removed roles or channels.
// AutoMod uses exempt channels only for text and announcement channels.
function automodExistingIds(list, kind) {
  const ids = [...new Set((list || []).map(String).filter((id) => /^\d{1,25}$/.test(id)))];
  if (kind === "role") {
    if (state.roleStatus !== "ready") return ids.slice(0, 50);
    const known = new Set((state.roles || []).map((r) => String(r.id)));
    return ids.filter((id) => known.has(id)).slice(0, 50);
  }
  if (state.channelStatus !== "ready") return ids.slice(0, 50);
  const known = new Set(
    (state.channels || []).filter((c) => c.type === 0 || c.type === 5).map((c) => String(c.id)),
  );
  return ids.filter((id) => known.has(id)).slice(0, 50);
}

function automodPayload(feature, draft) {
  const meta = {};
  if (feature.triggerType === 1) {
    const keywords = (draft.keywords || []).map(String).filter(Boolean).slice(0, 1000);
    const regexes = feature.regex ? [feature.regex] : [];
    if (!keywords.length && !regexes.length) throw new Error(dt("am.err.keywords"));
    if (keywords.length) meta.keyword_filter = keywords;
    if (regexes.length) meta.regex_patterns = regexes;
    if (draft.allow.length) meta.allow_list = (draft.allow || []).map(String).slice(0, 100);
  } else if (feature.triggerType === 5) {
    const limit = Number(draft.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 75) throw new Error(dt("am.err.mention"));
    meta.mention_total_limit = limit;
    meta.mention_raid_protection = Boolean(draft.raid);
  }

  const actions = [{ type: 1 }];
  if (draft.alertChannel && /^\d{1,25}$/.test(String(draft.alertChannel))) {
    actions.push({ type: 2, metadata: { channel_id: String(draft.alertChannel) } });
  }
  // Discord does not allow a timeout action on SPAM rules. DevBot applies the spam timeout itself.
  const mins = feature.triggerType === 3 ? 0 : Number(draft.timeoutMin) || 0;
  if (mins > 0) {
    actions.push({ type: 3, metadata: { duration_seconds: Math.round(Math.min(mins, 40320) * 60) } });
  }

  return {
    name: automodRuleName(feature),
    event_type: 1,
    trigger_type: feature.triggerType,
    trigger_metadata: meta,
    actions,
    enabled: Boolean(draft.enabled),
    exempt_roles: automodExistingIds(draft.exemptRoles, "role"),
    exempt_channels: automodExistingIds(draft.exemptChannels, "channel"),
  };
}

async function saveAutomodFeature(feature, draft) {
  const rule = automodRuleFor(feature.key);
  if (!state.guildId || !state.me?.authenticated) throw new Error(dt("am.loginToChange"));
  const gid = encodeURIComponent(String(state.guildId));

  // A feature that is off and has no Discord rule yet cannot store exemptions on Discord.
  // Save them on the server so they load again and move to Discord when the rule is created.
  if (!rule && !draft.enabled) {
    const saved = await apiFetch(`/api/guilds/${gid}/automod-pending/${encodeURIComponent(feature.key)}`, {
      method: "PUT",
      body: JSON.stringify({
        exempt_roles: automodExistingIds(draft.exemptRoles, "role"),
        exempt_channels: automodExistingIds(draft.exemptChannels, "channel"),
      }),
    });
    draft.exemptRoles = [...(saved.exempt_roles || [])];
    draft.exemptChannels = [...(saved.exempt_channels || [])];
    return;
  }

  const payload = automodPayload(feature, draft);
  const base = `/api/discord/guilds/${gid}/automod`;
  if (rule) {
    const updated = await apiFetch(`${base}/${encodeURIComponent(String(rule.id))}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    const idx = state.automod.findIndex((r) => String(r.id) === String(rule.id));
    if (idx >= 0) state.automod[idx] = updated || { ...rule, ...payload };
  } else {
    const created = await apiFetch(base, { method: "POST", body: JSON.stringify(payload) });
    if (created) state.automod.push(created);
  }
  // Keep the picker in sync with what Discord accepted.
  draft.exemptRoles = [...payload.exempt_roles];
  draft.exemptChannels = [...payload.exempt_channels];
  // The Discord rule now holds the exemptions, so the local pending copy is no longer needed.
  try {
    await apiFetch(`/api/guilds/${gid}/automod-pending/${encodeURIComponent(feature.key)}`, {
      method: "PUT",
      body: JSON.stringify({ exempt_roles: [], exempt_channels: [] }),
    });
  } catch {
    // The rule is saved; the pending copy is ignored while the rule exists.
  }
}

// Saves one AutoMod card. keepOpen keeps the channel/role picker panel and the card on screen.
async function commitAutomod(key, { keepOpen = false } = {}) {
  const statusEl = keepOpen ? document.querySelector(`[data-am-save="${key}"]`) : null;
  const setStatus = (text, cls) => {
    if (!statusEl) return;
    statusEl.textContent = text || "";
    statusEl.className = cls ? `am-save ${cls}` : "am-save";
  };
  if (!state.me?.authenticated) {
    notify(dt("msg.loginNeeded"), true);
    renderAutomod();
    return;
  }
  const feature = AUTOMOD_FEATURES.find((f) => f.key === key);
  const draft = state.automodDraft[key];
  if (!feature || !draft) return;
  if (keepOpen) setStatus(dt("am.saving"), "");
  try {
    await saveAutomodFeature(feature, draft);
    if (keepOpen) {
      setStatus(dt("am.saveOk"), "ok");
      pushRecent(`${dt(feature.nameKey)}: ${dt("am.saved")}`);
      syncAutomodPickUi(key, "exemptChannels");
      syncAutomodPickUi(key, "exemptRoles");
      return;
    }
    notify(`${dt(feature.nameKey)}: ${dt("am.saved")}`);
  } catch (err) {
    if (keepOpen) {
      setStatus(err.message || dt("am.saveFailed"), "err");
      state.automodDraft[key] = automodDraftFromRule(automodRuleFor(key));
      notify(err.message, true);
      renderAutomod();
      return;
    }
    notify(err.message, true);
  }
  renderAutomod();
}

// Saves the DevBot spam timeout settings (Discord does not allow a timeout on SPAM rules).
async function commitSpamGuard() {
  const draft = state.automodDraft.spam;
  if (!draft) return;
  if (!state.me?.authenticated) {
    notify(dt("msg.loginNeeded"), true);
    renderAutomod();
    return;
  }
  try {
    const saved = await apiFetch(`/api/guilds/${encodeURIComponent(String(state.guildId))}/spam-guard`, {
      method: "PUT",
      body: JSON.stringify({
        max_messages: draft.spamMax,
        window_seconds: draft.spamWindow,
        timeout_minutes: draft.spamTimeout,
      }),
    });
    draft.spamMax = Number(saved?.max_messages) || draft.spamMax;
    draft.spamWindow = Number(saved?.window_seconds) || draft.spamWindow;
    draft.spamTimeout = Number(saved?.timeout_minutes) || 0;
    notify(`${dt("am.spam.name")}: ${dt("am.saved")}`);
  } catch (err) {
    notify(err.message, true);
  }
  renderAutomod();
}

async function onAutomodToggle(input) {
  const key = input.dataset.amToggle;
  const feature = AUTOMOD_FEATURES.find((f) => f.key === key);
  const draft = state.automodDraft[key];
  if (!feature || !draft) return;
  const want = input.checked;
  if (!state.me?.authenticated) {
    input.checked = !want;
    notify(dt("msg.loginNeeded"), true);
    return;
  }
  if (!state.guildId) {
    input.checked = !want;
    notify(dt("msg.pickServer"), true);
    return;
  }
  draft.enabled = want;
  if (!want && !automodRuleFor(key)) {
    renderAutomod();
    return;
  }
  input.disabled = true;
  try {
    await saveAutomodFeature(feature, draft);
    const stateText = want ? dt("am.enabled") : dt("am.disabled");
    pushRecent(`${dt(feature.nameKey)} ${stateText}`);
    notify(`${dt(feature.nameKey)}: ${stateText}.`);
  } catch (err) {
    draft.enabled = !want;
    notify(err.message, true);
  }
  renderAutomod();
}

function automodTagsHtml(kind, list, placeholder, disabled) {
  const chips = (list || [])
    .map(
      (value, idx) =>
        `<span class="am-tag">${escapeHtml(value)}<button type="button" data-am-remove="${kind}:${idx}" ${disabled} aria-label="Remove">×</button></span>`,
    )
    .join("");
  return `<div class="am-tags">${chips}<input type="text" data-am-add="${kind}" placeholder="${escapeHtml(placeholder)}" ${disabled} autocomplete="off" /></div>`;
}

function automodPickItems(kind) {
  if (kind === "exemptChannels") {
    return (state.channels || [])
      .filter((c) => c.type === 0 || c.type === 5)
      .map((c) => ({
        id: String(c.id),
        name: `${channelPrefix(c.type)} ${c.name}`,
        hay: String(c.name).toLowerCase(),
      }));
  }
  return (state.roles || []).map((r) => ({
    id: String(r.id),
    name: `@${r.name}`,
    hay: String(r.name).toLowerCase(),
    color: r.color,
  }));
}

// Returns loading, error, empty or ready for the channel/role picker of an AutoMod card.
function automodPickState(kind) {
  const isCh = kind === "exemptChannels";
  const status = isCh ? state.channelStatus : state.roleStatus;
  const items = automodPickItems(kind);
  if (status === "error") return { status: "error", items, msg: isCh ? state.channelsError : state.rolesError };
  if (status === "loading" || (status === "idle" && state.guildId)) return { status: "loading", items };
  if (status === "ready" && !items.length) return { status: "empty", items };
  return { status: "ready", items };
}

function automodPickChipsHtml(kind, selected, readOnly, key) {
  const ids = (selected || []).map(String);
  if (!ids.length) {
    return `<span class="am-pick-none">${escapeHtml(dt(kind === "exemptChannels" ? "am.noExemptChannels" : "am.noExemptRoles"))}</span>`;
  }
  const isRole = kind === "exemptRoles";
  return ids
    .map((id) => {
      const item = isRole
        ? (state.roles || []).find((r) => String(r.id) === id)
        : (state.channels || []).find((c) => String(c.id) === id && (c.type === 0 || c.type === 5));
      const label = item
        ? isRole
          ? `@${item.name}`
          : `${channelPrefix(item.type)} ${item.name}`
        : dt(isRole ? "am.roleGone" : "am.channelGone", { id });
      const dot = isRole
        ? `<span class="role-dot ${item ? "" : "missing"}"${item ? ` style="background:${hexColor(item.color)}"` : ""}></span>`
        : "";
      const remove = readOnly
        ? ""
        : `<button type="button" data-am-pick-remove data-am-key="${key}" data-kind="${kind}" data-id="${escapeHtml(id)}" aria-label="Remove">×</button>`;
      return `<span class="am-pick-chip ${item ? "" : "missing"}">${dot}${escapeHtml(label)}${remove}</span>`;
    })
    .join("");
}

// Searchable checkbox picker for exempt channels and roles. Keeps the panel open across saves.
function automodPickHtml(kind, draft, readOnly, key) {
  const isCh = kind === "exemptChannels";
  const selected = new Set(((isCh ? draft.exemptChannels : draft.exemptRoles) || []).map(String));
  const chips = `<div class="am-pick-chips" data-am-pick-chips="${kind}">${automodPickChipsHtml(kind, [...selected], readOnly, key)}</div>`;
  const info = automodPickState(kind);
  const hint = escapeHtml(dt(isCh ? "am.exemptChannelsHint" : "am.exemptRolesHint"));
  if (info.status === "loading") {
    return `<div class="am-pick">${chips}<div class="am-pick-state"><span class="tk-spinner"></span>${escapeHtml(dt("am.dirLoading"))}</div></div>`;
  }
  if (info.status === "error") {
    return `<div class="am-pick">${chips}<div class="am-pick-state error"><span>${escapeHtml(dt("am.dirError", { msg: info.msg || "" }))}</span><button class="btn secondary small" type="button" data-am-pick-retry>${escapeHtml(dt("am.retry"))}</button></div></div>`;
  }
  if (info.status === "empty") {
    return `<div class="am-pick">${chips}<div class="am-pick-state"><span>${escapeHtml(dt(isCh ? "am.noChannels" : "am.noRoles"))}</span><button class="btn secondary small" type="button" data-am-pick-retry>${escapeHtml(dt("am.retry"))}</button></div></div>`;
  }
  const controls = readOnly
    ? ""
    : `<div class="am-pick-controls">
        <button class="btn secondary small" type="button" data-am-pick-toggle="${kind}">${escapeHtml(dt(isCh ? "am.chooseChannels" : "am.chooseRoles"))}</button>
        <span class="am-hint" data-am-pick-count="${kind}">${escapeHtml(dt("am.pickedN", { n: selected.size }))}</span>
        <span class="am-hint">${hint}</span>
      </div>
      <div class="am-pick-panel hidden" data-am-pick-panel="${kind}">
        <input class="picker-search" type="search" data-am-pick-search="${kind}" placeholder="${escapeHtml(dt(isCh ? "am.searchChannels" : "am.searchRoles"))}" autocomplete="off" />
        <div class="am-pick-list">
          ${info.items
            .map(
              (it) => `<label class="am-pick-item" data-am-pick-name="${escapeHtml(it.hay)}">
                <input type="checkbox" data-am-pick-check data-am-key="${key}" data-kind="${kind}" value="${escapeHtml(it.id)}" ${selected.has(it.id) ? "checked" : ""} />
                ${it.color !== undefined ? `<span class="role-dot" style="background:${hexColor(it.color)}"></span>` : ""}
                <span>${escapeHtml(it.name)}</span>
              </label>`,
            )
            .join("")}
        </div>
        <p class="am-pick-nomatch hidden" data-am-pick-nomatch="${kind}">${escapeHtml(dt("am.noMatch"))}</p>
      </div>`;
  return `<div class="am-pick">${chips}${controls}</div>`;
}

function syncAutomodPickUi(key, kind) {
  const card = document.querySelector(`.am-card[data-am-key="${key}"]`);
  const draft = state.automodDraft[key];
  if (!card || !draft) return;
  const list = kind === "exemptChannels" ? draft.exemptChannels : draft.exemptRoles;
  const chips = card.querySelector(`[data-am-pick-chips="${kind}"]`);
  if (chips) chips.innerHTML = automodPickChipsHtml(kind, list, !state.me?.authenticated, key);
  const count = card.querySelector(`[data-am-pick-count="${kind}"]`);
  if (count) count.textContent = dt("am.pickedN", { n: (list || []).length });
}

function automodFeatureCard(feature) {
  const draft = state.automodDraft[feature.key] || (state.automodDraft[feature.key] = defaultAutomodDraft());
  const open = state.automodOpen.has(feature.key);
  const readOnly = !state.me?.authenticated;
  const dis = readOnly ? "disabled" : "";
  const lockTitle = readOnly ? dt("am.loginToChange") : "";
  const key = feature.key;

  const alertChannels = (state.channels || []).filter((c) => c.type === 0 || c.type === 5);
  const channelOptions = (list, selected) =>
    list
      .map((c) => {
        const id = String(c.id);
        return `<option value="${escapeHtml(id)}" ${selected.includes(id) ? "selected" : ""}>${channelPrefix(c.type)} ${escapeHtml(c.name)}</option>`;
      })
      .join("");

  const fields = [];
  if (feature.keywords) {
    fields.push(`<div><div class="am-label">${escapeHtml(dt("am.keywords"))}</div>${automodTagsHtml("keywords", draft.keywords, dt("am.addKeyword"), dis)}</div>`);
  }
  if (feature.allow) {
    const label = feature.allowKey ? dt(feature.allowKey) : dt("am.allowed");
    const ph = feature.key === "links" ? dt("am.addDomain") : dt("am.addKeyword");
    fields.push(`<div><div class="am-label">${escapeHtml(label)}</div>${automodTagsHtml("allow", draft.allow, ph, dis)}</div>`);
  }
  if (feature.mention) {
    fields.push(`<div class="am-grid2">
      <div class="field"><label>${escapeHtml(dt("am.limit"))}</label><input type="number" min="1" max="75" data-am-limit="${key}" value="${Number(draft.limit) || 5}" ${dis} /></div>
      <label class="checkbox-row"><input type="checkbox" data-am-raid="${key}" ${draft.raid ? "checked" : ""} ${dis} /><span>${escapeHtml(dt("am.raid"))}</span></label>
    </div>`);
  }
  if (feature.key === "spam") {
    const spamMax = Math.max(2, Math.min(50, Number(draft.spamMax) || 5));
    const spamWindow = Math.max(3, Math.min(120, Number(draft.spamWindow) || 10));
    fields.push(`<div class="am-grid2">
      <div class="field"><label for="amSpamMax">${escapeHtml(dt("am.spamMax"))}</label><input id="amSpamMax" type="number" min="2" max="50" step="1" data-am-spam-max="${key}" value="${spamMax}" ${dis} /></div>
      <div class="field"><label for="amSpamWindow">${escapeHtml(dt("am.spamWindow"))}</label><input id="amSpamWindow" type="number" min="3" max="120" step="1" data-am-spam-window="${key}" value="${spamWindow}" ${dis} /></div>
    </div>`);
    fields.push(`<p class="am-note">${escapeHtml(dt("am.spamNote"))}</p>`);
  }

  const actionsHtml = `
    <div class="am-grid2">
      <div>
        <div class="am-label">${escapeHtml(dt("am.exemptChannels"))}</div>
        ${automodPickHtml("exemptChannels", draft, readOnly, key)}
      </div>
      <div>
        <div class="am-label">${escapeHtml(dt("am.exemptRoles"))}</div>
        ${automodPickHtml("exemptRoles", draft, readOnly, key)}
      </div>
    </div>
    <div>
      <div class="am-label">${escapeHtml(dt("am.actions"))}</div>
      <div class="am-actions">
        <div class="am-action active">
          <div class="am-act-main"><span class="am-act-ico">✕</span><span>${escapeHtml(dt("am.block"))}</span></div>
          <input type="checkbox" checked disabled aria-label="${escapeHtml(dt("am.block"))}" />
        </div>
        <div class="am-action ${draft.alertChannel ? "active" : ""}">
          <div class="am-act-main"><span class="am-act-ico">#</span><span>${escapeHtml(dt("am.alert"))}</span></div>
          <select data-am-alert="${key}" ${dis} aria-label="${escapeHtml(dt("am.logChannel"))}">
            <option value="">${escapeHtml(dt("am.noAlert"))}</option>
            ${channelOptions(alertChannels, draft.alertChannel ? [String(draft.alertChannel)] : [])}
          </select>
        </div>
        <div class="am-action ${Number(feature.key === "spam" ? draft.spamTimeout : draft.timeoutMin) > 0 ? "active" : ""}">
          <div class="am-act-main"><span class="am-act-ico">◷</span><span>${escapeHtml(dt("am.timeout"))}</span></div>
          ${feature.key === "spam"
            ? `<input type="number" min="0" max="40320" data-am-spam-timeout="${key}" value="${Number(draft.spamTimeout) || 0}" ${dis} aria-label="${escapeHtml(dt("am.timeoutDuration"))}" />`
            : `<input type="number" min="0" max="40320" data-am-timeout="${key}" value="${Number(draft.timeoutMin) || 0}" ${dis} aria-label="${escapeHtml(dt("am.timeoutDuration"))}" />`}
          <span class="am-note">${escapeHtml(dt("am.minutes"))}</span>
        </div>
      </div>
    </div>`;

  return `<div class="am-card ${draft.enabled ? "on" : ""} ${open ? "open" : ""}" data-am-key="${key}">
    <div class="am-head" data-am-expand="${key}">
      <span class="am-icon">${feature.glyph}</span>
      <div class="am-text">
        <b>${escapeHtml(dt(feature.nameKey))}</b>
        <span>${escapeHtml(dt(feature.descKey))}</span>
      </div>
      <label class="switch" title="${escapeHtml(lockTitle || dt("am.toggleTitle"))}">
        <input type="checkbox" data-am-toggle="${key}" ${draft.enabled ? "checked" : ""} ${dis} />
        <span class="slider"></span>
      </label>
      <button class="am-chev" type="button" aria-label="${escapeHtml(dt("am.expand"))}">⌄</button>
    </div>
    <div class="am-body ${open ? "" : "hidden"}">
      ${fields.join("")}
      ${actionsHtml}
      <div class="am-save-line"><span class="am-save" data-am-save="${key}"></span></div>
    </div>
  </div>`;
}

function renderAutomod() {
  const el = $("automodList");
  if (!el) return;
  const readOnly = !state.me?.authenticated;
  let active = 0;
  AUTOMOD_FEATURES.forEach((f) => {
    if (state.automodDraft[f.key]?.enabled) active += 1;
  });
  $("countAutomod").textContent = String(active);
  $("automodCount").textContent = dt("am.activeN", { n: active });
  renderOverview();

  if (!state.guildId) {
    el.innerHTML = `<div class="empty-state small">${escapeHtml(readOnly ? dt("am.loginNeeded") : dt("am.selectServer"))}</div>`;
    return;
  }
  if (state.automodStatus === "loading") {
    el.innerHTML = `<div class="empty-state small"><span class="tk-spinner"></span>${escapeHtml(dt("am.loading"))}</div>`;
    return;
  }
  if (state.automodStatus === "error") {
    el.innerHTML = `<div class="am-load-error"><span>${escapeHtml(dt("am.loadError", { msg: state.automodError || "" }))}</span><button class="btn secondary small" type="button" data-am-reload>${escapeHtml(dt("am.retry"))}</button></div>`;
    return;
  }

  const cards = AUTOMOD_FEATURES.map(automodFeatureCard);
  const others = (state.automod || []).filter((r) => !AUTOMOD_FEATURES.some((f) => r.name === automodRuleName(f)));
  if (others.length) {
    const dis = readOnly ? "disabled" : "";
    cards.push(`<div class="am-other-title">${escapeHtml(dt("am.other"))}</div>`);
    for (const rule of others) {
      const id = escapeHtml(String(rule.id));
      const typeLabel = { 1: "Keyword", 3: "Spam", 4: "Keyword preset", 5: "Mention spam" }[rule.trigger_type] || "Rule";
      cards.push(`<div class="am-card ${rule.enabled ? "on" : ""}">
        <div class="am-head" style="cursor:default">
          <span class="am-icon">•</span>
          <div class="am-text"><b>${escapeHtml(rule.name || "AutoMod rule")}</b><span>${escapeHtml(typeLabel)}</span></div>
          <label class="switch" title="${escapeHtml(dt("am.toggleTitle"))}">
            <input type="checkbox" data-am-other-toggle="${id}" ${rule.enabled ? "checked" : ""} ${dis} />
            <span class="slider"></span>
          </label>
          <button class="am-chev" type="button" data-am-other-delete="${id}" title="${escapeHtml(dt("am.delete"))}" ${dis}>🗑</button>
        </div>
      </div>`);
    }
  }
  el.innerHTML = cards.join("");
}

function resetAutomodDrafts() {
  state.automodStatus = "idle";
  state.automodError = "";
  state.automodDraft = {};
  AUTOMOD_FEATURES.forEach((f) => {
    state.automodDraft[f.key] = defaultAutomodDraft();
  });
}

async function loadAutomod() {
  if (!state.guildId) {
    state.automod = [];
    resetAutomodDrafts();
    renderAutomod();
    return;
  }
  const requestedGuild = String(state.guildId);
  state.automodStatus = "loading";
  state.automodError = "";
  renderAutomod();
  const gid = encodeURIComponent(requestedGuild);
  let pending = {};
  let spamGuard = null;
  try {
    const [rules, pendingRes, spamGuardRes] = await Promise.all([
      apiFetch(`/api/discord/guilds/${gid}/automod`),
      apiFetch(`/api/guilds/${gid}/automod-pending`).catch(() => ({ drafts: {} })),
      apiFetch(`/api/guilds/${gid}/spam-guard`).catch(() => null),
    ]);
    if (String(state.guildId) !== requestedGuild) return;
    state.automod = Array.isArray(rules) ? rules : [];
    pending = pendingRes && pendingRes.drafts && typeof pendingRes.drafts === "object" ? pendingRes.drafts : {};
    spamGuard = spamGuardRes && typeof spamGuardRes === "object" ? spamGuardRes : null;
    state.automodStatus = "ready";
  } catch (err) {
    if (String(state.guildId) !== requestedGuild) return;
    state.automod = [];
    state.automodStatus = "error";
    state.automodError = err.message || "";
    notify(`AutoMod: ${err.message}`, true);
  }
  if (String(state.guildId) !== requestedGuild) return;
  AUTOMOD_FEATURES.forEach((f) => {
    const rule = automodRuleFor(f.key);
    const draft = automodDraftFromRule(rule);
    // Saved exemptions for a feature that has no Discord rule yet come from the server storage.
    if (!rule && pending[f.key]) {
      draft.exemptRoles = (pending[f.key].exempt_roles || []).map(String);
      draft.exemptChannels = (pending[f.key].exempt_channels || []).map(String);
    }
    state.automodDraft[f.key] = draft;
  });
  // Bot spam timeout settings come from the server storage, not from the Discord rule.
  const spamDraft = state.automodDraft.spam;
  if (spamDraft && spamGuard) {
    spamDraft.spamMax = Number(spamGuard.max_messages) || 5;
    spamDraft.spamWindow = Number(spamGuard.window_seconds) || 10;
    spamDraft.spamTimeout = Number(spamGuard.timeout_minutes) || 0;
  }
  renderAutomod();
}

// Reloads the server channel/role directory after a failed load or an empty result.
async function retryAutomodDirectory() {
  if (!state.guildId) return;
  await fetchGuildDirectory();
  renderAutomod();
}

$("automodList").addEventListener("click", async (e) => {
  const pickToggle = e.target.closest("[data-am-pick-toggle]");
  if (pickToggle) {
    e.preventDefault();
    const card = pickToggle.closest("[data-am-key]");
    const panel = card?.querySelector(`[data-am-pick-panel="${pickToggle.dataset.amPickToggle}"]`);
    if (!panel) return;
    const willOpen = panel.classList.contains("hidden");
    panel.classList.toggle("hidden", !willOpen);
    if (willOpen) {
      const search = panel.querySelector("[data-am-pick-search]");
      if (search) {
        search.value = "";
        search.dispatchEvent(new Event("input", { bubbles: true }));
        search.focus();
      }
    }
    return;
  }

  const pickRemove = e.target.closest("[data-am-pick-remove]");
  if (pickRemove) {
    e.preventDefault();
    if (!state.me?.authenticated) return;
    const kind = pickRemove.dataset.kind === "exemptChannels" ? "exemptChannels" : "exemptRoles";
    const key = pickRemove.dataset.amKey;
    const id = String(pickRemove.dataset.id);
    const draft = state.automodDraft[key];
    if (!draft) return;
    draft[kind] = (draft[kind] || []).filter((x) => String(x) !== id);
    const card = pickRemove.closest("[data-am-key]");
    const box = card?.querySelector(`[data-am-pick-check][data-kind="${kind}"][value="${id}"]`);
    if (box) box.checked = false;
    syncAutomodPickUi(key, kind);
    await commitAutomod(key, { keepOpen: true });
    return;
  }

  const pickRetry = e.target.closest("[data-am-pick-retry]");
  if (pickRetry) {
    e.preventDefault();
    await retryAutomodDirectory();
    return;
  }

  const reload = e.target.closest("[data-am-reload]");
  if (reload) {
    e.preventDefault();
    await loadAutomod();
    return;
  }

  const remove = e.target.closest("[data-am-remove]");
  if (remove) {
    e.preventDefault();
    e.stopPropagation();
    if (!state.me?.authenticated) return;
    const card = remove.closest("[data-am-key]");
    const key = card?.dataset.amKey;
    if (!key) return;
    const [kind, idxRaw] = String(remove.dataset.amRemove).split(":");
    const draft = state.automodDraft[key];
    const listKey = kind === "allow" ? "allow" : "keywords";
    draft[listKey].splice(Number(idxRaw), 1);
    await commitAutomod(key);
    return;
  }

  const otherDelete = e.target.closest("[data-am-other-delete]");
  if (otherDelete) {
    if (!state.me?.authenticated) {
      notify(dt("msg.loginNeeded"), true);
      return;
    }
    if (!window.confirm(dt("am.deleteConfirm"))) return;
    const ruleId = otherDelete.dataset.amOtherDelete;
    try {
      await apiFetch(
        `/api/discord/guilds/${encodeURIComponent(String(state.guildId))}/automod/${encodeURIComponent(ruleId)}`,
        { method: "DELETE" },
      );
      state.automod = state.automod.filter((r) => String(r.id) !== String(ruleId));
      renderAutomod();
      notify(dt("am.deleted"));
    } catch (err) {
      notify(err.message, true);
    }
    return;
  }

  if (e.target.closest(".switch")) return;
  const head = e.target.closest(".am-head");
  if (!head || !head.dataset.amExpand) return;
  const key = head.dataset.amExpand;
  if (state.automodOpen.has(key)) state.automodOpen.delete(key);
  else state.automodOpen.add(key);
  renderAutomod();
});

$("automodList").addEventListener("change", async (e) => {
  const t = e.target;
  if (!t || !t.dataset) return;

  if (t.dataset.amToggle) {
    await onAutomodToggle(t);
    return;
  }

  if (t.dataset.amOtherToggle) {
    if (!state.me?.authenticated) {
      t.checked = !t.checked;
      notify(dt("msg.loginNeeded"), true);
      return;
    }
    const ruleId = t.dataset.amOtherToggle;
    const enabled = t.checked;
    try {
      const updated = await apiFetch(
        `/api/discord/guilds/${encodeURIComponent(String(state.guildId))}/automod/${encodeURIComponent(ruleId)}`,
        { method: "PATCH", body: JSON.stringify({ enabled }) },
      );
      const rule = state.automod.find((r) => String(r.id) === String(ruleId));
      if (rule) rule.enabled = updated?.enabled ?? enabled;
      renderAutomod();
    } catch (err) {
      t.checked = !enabled;
      notify(err.message, true);
    }
    return;
  }

  // Exempt channel/role checkboxes are handled by the picker listener below (keeps the panel open).
  if (t.hasAttribute("data-am-pick-check")) return;

  const card = t.closest("[data-am-key]");
  if (!card) return;
  const key = card.dataset.amKey;
  const draft = state.automodDraft[key];
  if (!draft) return;

  if ("amLimit" in t.dataset) draft.limit = Number(t.value) || 5;
  if ("amRaid" in t.dataset) draft.raid = t.checked;
  if ("amAlert" in t.dataset) draft.alertChannel = t.value;
  if ("amSpamTimeout" in t.dataset || "amSpamMax" in t.dataset || "amSpamWindow" in t.dataset) {
    if ("amSpamTimeout" in t.dataset) draft.spamTimeout = Math.max(0, Math.min(40320, Math.round(Number(t.value) || 0)));
    if ("amSpamMax" in t.dataset) draft.spamMax = Math.max(2, Math.min(50, Math.round(Number(t.value) || 5)));
    if ("amSpamWindow" in t.dataset) draft.spamWindow = Math.max(3, Math.min(120, Math.round(Number(t.value) || 10)));
    await commitSpamGuard();
    return;
  }
  if ("amTimeout" in t.dataset) draft.timeoutMin = Math.max(0, Math.min(40320, Number(t.value) || 0));
  await commitAutomod(key);
});

$("automodList").addEventListener("change", async (e) => {
  const t = e.target;
  if (!t || !t.dataset || !t.hasAttribute("data-am-pick-check")) return;
  if (!state.me?.authenticated) {
    t.checked = !t.checked;
    notify(dt("msg.loginNeeded"), true);
    return;
  }
  const kind = t.dataset.kind === "exemptChannels" ? "exemptChannels" : "exemptRoles";
  const key = t.dataset.amKey;
  const draft = state.automodDraft[key];
  if (!draft) return;
  const id = String(t.value);
  const set = new Set((draft[kind] || []).map(String));
  if (t.checked) set.add(id);
  else set.delete(id);
  draft[kind] = [...set];
  syncAutomodPickUi(key, kind);
  await commitAutomod(key, { keepOpen: true });
});

$("automodList").addEventListener("input", (e) => {
  const search = e.target?.closest?.("[data-am-pick-search]");
  if (!search) return;
  const panel = search.closest("[data-am-pick-panel]");
  if (!panel) return;
  const q = String(search.value || "").trim().toLowerCase();
  let shown = 0;
  panel.querySelectorAll(".am-pick-item").forEach((row) => {
    const hit = !q || String(row.dataset.amPickName || "").includes(q);
    row.classList.toggle("is-hidden", !hit);
    if (hit) shown += 1;
  });
  const nomatch = panel.querySelector("[data-am-pick-nomatch]");
  if (nomatch) nomatch.classList.toggle("hidden", shown > 0);
});

$("automodList").addEventListener("keydown", async (e) => {
  const t = e.target;
  if (!t?.dataset?.amAdd) return;
  if (e.key !== "Enter" && e.key !== ",") return;
  e.preventDefault();
  if (!state.me?.authenticated) {
    notify(dt("msg.loginNeeded"), true);
    return;
  }
  const card = t.closest("[data-am-key]");
  const key = card?.dataset.amKey;
  const draft = state.automodDraft[key];
  if (!draft) return;
  const kind = t.dataset.amAdd === "allow" ? "allow" : "keywords";
  const values = String(t.value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  t.value = "";
  let changed = false;
  for (const value of values) {
    const val = value.slice(0, 60);
    if (!draft[kind].includes(val) && draft[kind].length < 1000) {
      draft[kind].push(val);
      changed = true;
    }
  }
  if (!changed) return;
  await commitAutomod(key);
  document.querySelector(`[data-am-add="${kind}"]`)?.focus();
});

/* ---------- Discord Logs (per-event channel + color) ---------- */

const LOG_GROUPS = [
  { key: "members", glyph: "❖", titleKey: "logs.group.members" },
  { key: "roles", glyph: "♛", titleKey: "logs.group.roles" },
  { key: "messages", glyph: "✉", titleKey: "logs.group.messages" },
  { key: "channels", glyph: "⌗", titleKey: "logs.group.channels" },
  { key: "voice", glyph: "♪", titleKey: "logs.group.voice" },
];

const LOG_EVENTS = [
  { key: "member_banned", group: "members", glyph: "⛔", color: "#ef4444" },
  { key: "member_timeout", group: "members", glyph: "◷", color: "#f59e0b" },
  { key: "member_kicked", group: "members", glyph: "⇥", color: "#f97316" },
  { key: "member_unbanned", group: "members", glyph: "✓", color: "#22c55e" },
  { key: "member_joined", group: "members", glyph: "＋", color: "#22c55e" },
  { key: "member_left", group: "members", glyph: "－", color: "#94a3b8" },
  { key: "nickname_changed", group: "members", glyph: "✎", color: "#6366f1" },
  { key: "role_given", group: "roles", glyph: "＋", color: "#6366f1" },
  { key: "role_removed", group: "roles", glyph: "－", color: "#f43f5e" },
  { key: "role_created", group: "roles", glyph: "✚", color: "#a855f7" },
  { key: "role_updated", group: "roles", glyph: "✎", color: "#a855f7" },
  { key: "role_deleted", group: "roles", glyph: "✕", color: "#f43f5e" },
  { key: "server_updated", group: "roles", glyph: "⚙", color: "#f59e0b" },
  { key: "emojis_updated", group: "roles", glyph: "☺", color: "#ec4899" },
  { key: "stickers_updated", group: "roles", glyph: "◈", color: "#ec4899" },
  { key: "server_invites", group: "roles", glyph: "✉", color: "#14b8a6" },
  { key: "message_deleted", group: "messages", glyph: "✕", color: "#ef4444" },
  { key: "messages_deleted", group: "messages", glyph: "⌫", color: "#ef4444" },
  { key: "message_edited", group: "messages", glyph: "✎", color: "#eab308" },
  { key: "channel_created", group: "channels", glyph: "＋", color: "#06b6d4" },
  { key: "channel_updated", group: "channels", glyph: "✎", color: "#06b6d4" },
  { key: "channel_deleted", group: "channels", glyph: "✕", color: "#f43f5e" },
  { key: "thread_created", group: "channels", glyph: "＋", color: "#8b5cf6" },
  { key: "thread_updated", group: "channels", glyph: "✎", color: "#8b5cf6" },
  { key: "thread_deleted", group: "channels", glyph: "✕", color: "#f43f5e" },
  { key: "channel_permissions", group: "channels", glyph: "⚿", color: "#f59e0b" },
  { key: "voice_joined", group: "voice", glyph: "→", color: "#10b981" },
  { key: "voice_left", group: "voice", glyph: "←", color: "#94a3b8" },
  { key: "voice_move", group: "voice", glyph: "⇄", color: "#38bdf8" },
  { key: "voice_disconnect", group: "voice", glyph: "✕", color: "#ef4444" },
  { key: "voice_switched", group: "voice", glyph: "⇆", color: "#38bdf8" },
  { key: "voice_state", group: "voice", glyph: "◐", color: "#64748b" },
];

function logColorValid(value) {
  return /^#?[0-9a-fA-F]{6}$/.test(String(value ?? "").trim());
}

function normalizeLogHex(value) {
  const raw = String(value ?? "").trim().replace(/^#/, "");
  return `#${raw.toLowerCase()}`;
}

function logKey(draft) {
  return `${draft.enabled ? 1 : 0}|${draft.channel_id || ""}|${draft.color || ""}`;
}

function logColorError(key) {
  const draft = state.logDrafts[key];
  if (!draft || !logColorValid(draft.color)) return dt("logs.badColor");
  return "";
}

function logChannelOptions(selected) {
  const list = (state.channels || []).filter((c) => c.type === 0 || c.type === 5);
  let found = !selected;
  let html = `<option value="">${escapeHtml(dt("logs.noChannel"))}</option>`;
  html += list
    .map((c) => {
      const id = String(c.id);
      if (id === selected) found = true;
      return `<option value="${escapeHtml(id)}" ${selected === id ? "selected" : ""}>${channelPrefix(c.type)} ${escapeHtml(c.name)}</option>`;
    })
    .join("");
  if (!found) html += `<option value="${escapeHtml(selected)}" selected>Channel ${escapeHtml(selected)}</option>`;
  return html;
}

function logCard(event, draft, readOnly) {
  const key = event.key;
  const dis = readOnly ? "disabled" : "";
  const valid = logColorValid(draft.color);
  const color = valid ? normalizeLogHex(draft.color) : "#64748b";
  const dirty = logKey(draft) !== (draft.saved ?? logKey(draft));
  const err = logColorError(key);
  return `<article class="log-card ${draft.enabled ? "on" : ""} ${err ? "invalid" : ""}" data-log-card="${key}" style="--log:${color}">
    <div class="log-card-head">
      <span class="log-glyph">${event.glyph}</span>
      <div class="log-title">
        <b>${escapeHtml(dt(`logs.${key}.name`))}</b>
        <span>${escapeHtml(dt(`logs.${key}.desc`))}</span>
      </div>
      <label class="switch" title="${readOnly ? escapeHtml(dt("am.loginToChange")) : escapeHtml(dt("am.toggleTitle"))}">
        <input type="checkbox" data-log-toggle="${key}" ${draft.enabled ? "checked" : ""} ${dis} />
        <span class="slider"></span>
      </label>
    </div>
    <div class="log-card-body">
      <div class="log-field">
        <label>${escapeHtml(dt("logs.channel"))}</label>
        <select data-log-channel="${key}" ${dis}>${logChannelOptions(String(draft.channel_id || ""))}</select>
      </div>
      <div class="log-field">
        <label>${escapeHtml(dt("logs.color"))}</label>
        <div class="log-color-row">
          <span class="log-preview" data-log-swatch title="${escapeHtml(color)}"><i data-log-hex-label>${valid ? color : "—"}</i></span>
          <input class="log-hex" data-log-hex="${key}" type="text" value="${escapeHtml(draft.color || "")}" placeholder="#5865F2" maxlength="7" spellcheck="false" ${dis} aria-label="${escapeHtml(dt("logs.color"))}" />
          <label class="log-picker" title="${escapeHtml(dt("logs.pickColor"))}">
            <input type="color" data-log-picker="${key}" value="${color}" ${dis} aria-label="${escapeHtml(dt("logs.pickColor"))}" />
            <span>◉</span>
          </label>
        </div>
        <p class="log-color-err ${err ? "" : "hidden"}" data-log-err="${key}">${escapeHtml(err)}</p>
      </div>
    </div>
    <div class="log-card-foot">
      <span class="log-dirty ${dirty ? "" : "hidden"}" data-log-dirty="${key}">● ${escapeHtml(dt("logs.unsaved"))}</span>
      <button class="btn primary small" type="button" data-log-save="${key}" ${readOnly || !dirty || Boolean(err) ? "disabled" : ""}>${escapeHtml(dt("logs.save"))}</button>
    </div>
  </article>`;
}

function renderLogs() {
  const el = $("logsGroups");
  if (!el) return;
  const drafts = state.logDrafts || {};
  const readOnly = !state.me?.authenticated;

  let active = 0;
  const usedChannels = new Set();
  for (const key of Object.keys(drafts)) {
    if (!drafts[key].enabled) continue;
    active += 1;
    if (drafts[key].channel_id) usedChannels.add(drafts[key].channel_id);
  }
  $("countLogs").textContent = String(active);
  $("logsEnabledCount").textContent = dt("logs.activeN", { n: active });
  $("logsChannelCount").textContent = dt("logs.channelN", { n: usedChannels.size });
  renderOverview();
  const roBadge = $("logsReadOnly");
  if (roBadge) {
    roBadge.textContent = readOnly ? dt("logs.readOnlyShort") : "";
    roBadge.classList.toggle("hidden", !readOnly);
  }

  if (!state.guildId) {
    el.innerHTML = `<div class="empty-state">${escapeHtml(readOnly ? dt("logs.loginNeeded") : dt("logs.selectServer"))}</div>`;
    return;
  }
  if (!Object.keys(drafts).length) {
    el.innerHTML = `<div class="empty-state">${escapeHtml(dt("logs.empty"))}</div>`;
    return;
  }

  const q = (state.logSearch || "").trim().toLowerCase();
  const filter = state.logFilter || "all";
  const matches = (event) => {
    const draft = drafts[event.key];
    if (!draft) return false;
    const hay = `${dt(`logs.${event.key}.name`)} ${dt(`logs.${event.key}.desc`)} ${event.key}`.toLowerCase();
    if (q && !hay.includes(q)) return false;
    if (filter === "enabled" && !draft.enabled) return false;
    if (filter === "disabled" && draft.enabled) return false;
    return true;
  };

  const html = LOG_GROUPS.map((group) => {
    const all = LOG_EVENTS.filter((e) => e.group === group.key);
    const events = all.filter(matches);
    if (!events.length) return "";
    const on = all.filter((e) => drafts[e.key]?.enabled).length;
    return `<section class="logs-group">
      <div class="logs-group-head">
        <span class="logs-group-glyph">${group.glyph}</span>
        <h3>${escapeHtml(dt(group.titleKey))}</h3>
        <span class="logs-group-count">${on} / ${all.length}</span>
      </div>
      <div class="logs-grid">${events.map((e) => logCard(e, drafts[e.key], readOnly)).join("")}</div>
    </section>`;
  }).join("");

  el.innerHTML = html || `<div class="empty-state">${escapeHtml(dt("logs.empty"))}</div>`;
}

function syncLogCard(key) {
  const card = document.querySelector(`[data-log-card="${key}"]`);
  const draft = state.logDrafts[key];
  if (!card || !draft) return;
  const valid = logColorValid(draft.color);
  const color = valid ? normalizeLogHex(draft.color) : "#64748b";
  const err = valid ? "" : dt("logs.badColor");
  card.classList.toggle("on", Boolean(draft.enabled));
  card.classList.toggle("invalid", Boolean(err));
  card.style.setProperty("--log", color);
  const swatch = card.querySelector("[data-log-swatch]");
  if (swatch) {
    swatch.style.background = color;
    swatch.title = valid ? color : "";
  }
  const hexLabel = card.querySelector("[data-log-hex-label]");
  if (hexLabel) hexLabel.textContent = valid ? color : "—";
  const errEl = card.querySelector("[data-log-err]");
  if (errEl) {
    errEl.textContent = err;
    errEl.classList.toggle("hidden", !err);
  }
  const hexInput = card.querySelector("[data-log-hex]");
  if (hexInput && hexInput.value !== draft.color) hexInput.value = draft.color;
  const picker = card.querySelector("[data-log-picker]");
  if (picker && valid) picker.value = color;
  const dirty = logKey(draft) !== (draft.saved ?? logKey(draft));
  const dirtyEl = card.querySelector("[data-log-dirty]");
  if (dirtyEl) dirtyEl.classList.toggle("hidden", !dirty);
  const btn = card.querySelector("[data-log-save]");
  if (btn) {
    btn.disabled = !state.me?.authenticated || !state.guildId || !dirty || Boolean(err);
    btn.textContent = dt("logs.save");
  }
}

async function saveLogCard(key) {
  const draft = state.logDrafts[key];
  if (!draft) return;
  if (!state.me?.authenticated) {
    notify(dt("msg.loginNeeded"), true);
    return;
  }
  if (!state.guildId) {
    notify(dt("msg.pickServer"), true);
    return;
  }
  if (!logColorValid(draft.color)) {
    syncLogCard(key);
    notify(dt("logs.badColor"), true);
    return;
  }
  const color = normalizeLogHex(draft.color);
  const btn = document.querySelector(`[data-log-card="${key}"] [data-log-save]`);
  if (btn) {
    btn.disabled = true;
    btn.textContent = dt("logs.saving");
  }
  let ok = false;
  try {
    const saved = await apiFetch(
      `/api/guilds/${encodeURIComponent(String(state.guildId))}/logs/${encodeURIComponent(key)}`,
      {
        method: "PUT",
        body: JSON.stringify({ enabled: Boolean(draft.enabled), channel_id: String(draft.channel_id || ""), color }),
      },
    );
    draft.enabled = Boolean(saved.enabled);
    draft.channel_id = String(saved.channel_id || "");
    draft.color = saved.color || color;
    draft.saved = logKey(draft);
    ok = true;
    const name = dt(`logs.${key}.name`);
    pushRecent(`${name} — ${draft.enabled ? dt("am.enabled") : dt("am.disabled")}`);
    notify(`${name}: ${dt("logs.saved")}`);
  } catch (err) {
    notify(err.message, true);
  }
  if (ok) renderLogs();
  else syncLogCard(key);
}

async function loadLogs() {
  if (!state.guildId) {
    state.logDrafts = {};
    renderLogs();
    return;
  }
  const el = $("logsGroups");
  if (el) el.innerHTML = `<div class="empty-state small">${escapeHtml(dt("logs.loading"))}</div>`;
  try {
    const data = await apiFetch(`/api/guilds/${encodeURIComponent(String(state.guildId))}/logs`);
    const events = data.events || {};
    const drafts = {};
    for (const event of LOG_EVENTS) {
      const raw = events[event.key] || {};
      const draft = {
        enabled: Boolean(raw.enabled),
        channel_id: String(raw.channel_id || ""),
        color: typeof raw.color === "string" && raw.color ? raw.color : event.color,
      };
      draft.saved = logKey(draft);
      drafts[event.key] = draft;
    }
    state.logDrafts = drafts;
  } catch (err) {
    state.logDrafts = {};
    notify(`Logs: ${err.message}`, true);
  }
  renderLogs();
}

$("logsSearch").addEventListener("input", (e) => {
  state.logSearch = e.target.value;
  renderLogs();
});

$("logsFilterBar").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-log-filter]");
  if (!btn) return;
  state.logFilter = btn.dataset.logFilter;
  $("logsFilterBar").querySelectorAll(".filter-btn").forEach((b) => b.classList.toggle("active", b === btn));
  renderLogs();
});

$("logsGroups").addEventListener("click", (e) => {
  const saveBtn = e.target.closest("[data-log-save]");
  if (saveBtn) {
    saveLogCard(saveBtn.dataset.logSave);
    return;
  }
  const swatch = e.target.closest("[data-log-swatch]");
  if (swatch) {
    const card = swatch.closest("[data-log-card]");
    card?.querySelector("[data-log-hex]")?.focus();
  }
});

$("logsGroups").addEventListener("input", (e) => {
  const t = e.target;
  if (!t?.dataset) return;
  if (t.dataset.logHex) {
    const key = t.dataset.logHex;
    const draft = state.logDrafts[key];
    if (!draft) return;
    draft.color = String(t.value || "").trim();
    syncLogCard(key);
    return;
  }
  if (t.dataset.logPicker) {
    const key = t.dataset.logPicker;
    const draft = state.logDrafts[key];
    if (!draft) return;
    draft.color = String(t.value || "").toLowerCase();
    const card = t.closest("[data-log-card]");
    const hexInput = card?.querySelector("[data-log-hex]");
    if (hexInput) hexInput.value = draft.color;
    syncLogCard(key);
  }
});

$("logsGroups").addEventListener("change", (e) => {
  const t = e.target;
  if (!t?.dataset) return;
  if (t.dataset.logToggle) {
    const key = t.dataset.logToggle;
    const draft = state.logDrafts[key];
    if (!draft) return;
    if (!state.me?.authenticated) {
      t.checked = !t.checked;
      notify(dt("msg.loginNeeded"), true);
      return;
    }
    draft.enabled = Boolean(t.checked);
    syncLogCard(key);
    return;
  }
  if (t.dataset.logChannel) {
    const key = t.dataset.logChannel;
    const draft = state.logDrafts[key];
    if (!draft) return;
    draft.channel_id = String(t.value || "");
    syncLogCard(key);
    return;
  }
  if (t.dataset.logPicker) {
    const key = t.dataset.logPicker;
    const draft = state.logDrafts[key];
    if (!draft) return;
    draft.color = String(t.value || "").toLowerCase();
    const card = t.closest("[data-log-card]");
    const hexInput = card?.querySelector("[data-log-hex]");
    if (hexInput) hexInput.value = draft.color;
    syncLogCard(key);
  }
});

async function loadGuilds() {
  if (!state.me?.authenticated) {
    state.guilds = [];
    state.guildId = localStorage.getItem("devbot_guild_id") || "";
    guildSelect.innerHTML = `<option value="">${escapeHtml(dt("server.login"))}</option>`;
    guildSelect.disabled = true;
    state.roles = [];
    state.channels = [];
    state.roleStatus = "idle";
    state.rolesError = "";
    state.channelStatus = "idle";
    state.members = null;
    state.membersGuildId = "";
    state.settings = { auto_role_id: "", language: state.dashLang };
    state.automod = [];
    Object.values(state.pickers).forEach((p) => p.render());
    renderSettings();
    resetAutomodDrafts();
    renderAutomod();
    state.logDrafts = {};
    renderLogs();
    state.tickets = emptyTickets();
    renderTickets();
    resetLevelingState();
    renderLeveling();
    resetApplicationsState();
    renderApplications();
    resetAutoReplyState();
    renderAutoReply();
    return;
  }
  try {
    state.guilds = state.me.guilds
      .filter((g) => g.manageable && g.botPresent)
      .map((g) => ({ id: g.id, name: g.name, icon: g.icon }));
    if (!state.guilds.length) {
      state.guildId = "";
      guildSelect.innerHTML = `<option value="">${escapeHtml(dt("server.none"))}</option>`;
      guildSelect.disabled = true;
      state.roles = [];
      state.channels = [];
      state.roleStatus = "idle";
      state.rolesError = "";
      state.channelStatus = "idle";
      state.channelsError = "";
      state.members = null;
      state.membersGuildId = "";
      state.settings = { auto_role_id: "", language: state.dashLang };
      Object.values(state.pickers).forEach((p) => p.render());
      renderSettings();
      resetAutomodDrafts();
      renderAutomod();
      state.logDrafts = {};
      renderLogs();
      state.tickets = emptyTickets();
      renderTickets();
      resetApplicationsState();
      renderApplications();
      return;
    }
    guildSelect.disabled = false;
    guildSelect.innerHTML = state.guilds
      .map((g) => `<option value="${escapeHtml(String(g.id))}">${escapeHtml(g.name)}</option>`)
      .join("");
    const exists = state.guilds.some((g) => String(g.id) === String(state.guildId));
    state.guildId = exists ? String(state.guildId) : String(state.guilds[0].id);
    guildSelect.value = state.guildId;
    localStorage.setItem("devbot_guild_id", state.guildId);
    await loadGuildRolesAndChannels();
  } catch (err) {
    state.guilds = [];
    guildSelect.innerHTML = `<option value="">${escapeHtml(dt("server.error"))}</option>`;
    guildSelect.disabled = true;
    state.roles = [];
    state.channels = [];
    notify(`Servers fetch failed: ${err.message}`, true);
  }
}

guildSelect.addEventListener("change", async () => {
  state.guildId = String(guildSelect.value || "");
  localStorage.setItem("devbot_guild_id", state.guildId);
  await loadGuildRolesAndChannels();
  await loadCommands();
});

$("logoutBtn").addEventListener("click", async () => {
  try {
    await apiFetch("/auth/logout", { method: "POST" });
  } catch {
    // ignore
  }
  window.location.href = "/";
});

$("syncCommandsBtn").addEventListener("click", async () => {
  if (!state.me?.authenticated) {
    notify("Login with Discord to change settings.", true);
    return;
  }
  const btn = $("syncCommandsBtn");
  btn.disabled = true;
  try {
    const res = await apiFetch("/api/discord/sync", { method: "POST" });
    notify(`Synced ${res.commands} slash commands to ${res.guilds} server${res.guilds === 1 ? "" : "s"}.`);
  } catch (err) {
    notify(err.message, true);
  } finally {
    btn.disabled = false;
  }
});

/* ---------- Commands rendering ---------- */

function filteredCommands(category) {
  const tab = category === "general" ? "general-cmds" : "mod-cmds";
  const q = state.search[tab].trim().toLowerCase();
  const f = state.filter[tab];
  return state.commands.filter((c) => {
    if (c.category !== category) return false;
    if (q && !c.name.toLowerCase().includes(q) && !(c.description || "").toLowerCase().includes(q)) return false;
    if (f === "enabled" && !c.enabled) return false;
    if (f === "disabled" && c.enabled) return false;
    if (f === "admin" && !c.admin_only) return false;
    return true;
  });
}

function makeCard(cmd) {
  const aliases = (cmd.aliases || []).length;
  const enabledRoles = (cmd.enabled_roles || []).length;
  const disabledRoles = (cmd.disabled_roles || []).length;
  const enabledChans = (cmd.enabled_channels || []).length;
  const disabledChans = (cmd.disabled_channels || []).length;
  const badges = [
    cmd.admin_only ? `<span class="badge admin">Admin only</span>` : `<span class="badge">Members</span>`,
    aliases ? `<span class="badge brand">${aliases} alias${aliases > 1 ? "es" : ""}</span>` : "",
    enabledRoles ? `<span class="badge">+${enabledRoles} role${enabledRoles > 1 ? "s" : ""}</span>` : "",
    disabledRoles ? `<span class="badge">−${disabledRoles} role${disabledRoles > 1 ? "s" : ""}</span>` : "",
    enabledChans ? `<span class="badge">+${enabledChans} channel${enabledChans > 1 ? "s" : ""}</span>` : "",
    disabledChans ? `<span class="badge">−${disabledChans} channel${disabledChans > 1 ? "s" : ""}</span>` : "",
    cmd.auto_delete_bot_reply || cmd.auto_delete_command_message ? `<span class="badge ok">Auto-delete</span>` : "",
  ].filter(Boolean).join("");

  const readOnly = !state.me?.authenticated;
  const lockTitle = readOnly ? "Login with Discord to change settings" : "";
  return `
    <div class="cmd-card ${cmd.enabled ? "" : "disabled"}" data-command="${escapeHtml(cmd.name)}">
      <div>
        <div class="cmd-title">/${escapeHtml(cmd.name)}</div>
        <div class="cmd-desc">${escapeHtml(cmd.description || "")}</div>
        <div class="cmd-meta">${badges}</div>
      </div>
      <div class="cmd-controls">
        <label class="switch" title="${lockTitle || "Enable / disable"}">
          <input type="checkbox" data-toggle="${escapeHtml(cmd.name)}" ${cmd.enabled ? "checked" : ""} ${readOnly ? "disabled" : ""} />
          <span class="slider"></span>
        </label>
        <button class="icon-btn" type="button" data-edit="${escapeHtml(cmd.name)}" title="${lockTitle || "Configure"}" ${readOnly ? "disabled" : ""}>✎</button>
      </div>
    </div>`;
}

function renderCommands() {
  const general = filteredCommands("general");
  const mod = filteredCommands("moderation");
  const allGeneral = state.commands.filter((c) => c.category === "general").length;
  const allMod = state.commands.filter((c) => c.category === "moderation").length;

  const emptyText =
    state.commands.length === 0 ? state.commandsHint || dt("cmds.noCommands") : dt("cmds.noMatch");
  $("generalGrid").innerHTML = general.length ? general.map(makeCard).join("") : `<div class="empty-state">${escapeHtml(emptyText)}</div>`;
  $("modGrid").innerHTML = mod.length ? mod.map(makeCard).join("") : `<div class="empty-state">${escapeHtml(emptyText)}</div>`;
  $("countGeneral").textContent = String(allGeneral);
  $("countMod").textContent = String(allMod);
  renderOverview();
}

document.addEventListener("change", async (e) => {
  const name = e.target?.dataset?.toggle;
  if (!name) return;
  const cmd = state.commands.find((c) => c.name === name);
  if (!cmd) return;
  const enabled = e.target.checked;
  try {
    const updated = await saveCommandField(name, toPayload(cmd, { enabled }));
    Object.assign(cmd, updated);
    renderCommands();
    pushRecent(`/${name} ${enabled ? "enabled" : "disabled"}`);
    notify(`/${name} ${enabled ? "enabled" : "disabled"}`);
  } catch (err) {
    e.target.checked = !enabled;
    notify(err.message, true);
  }
});

document.addEventListener("click", (e) => {
  const editName = e.target?.dataset?.edit;
  if (editName) openEditModal(editName);
});

async function loadCommands() {
  try {
    const query = state.guildId ? `?guildId=${encodeURIComponent(state.guildId)}` : "";
    state.commands = await apiFetch(`/api/commands${query}`);
    state.commandsHint = "";
    renderCommands();
  } catch (err) {
    state.commands = [];
    state.commandsHint = dt("cmds.loginLoad");
    renderCommands();
    if (state.me?.authenticated) notify(err.message, true);
  }
}

/* ---------- Search & filters ---------- */

function bindToolbar(tabKey, inputId, filterBarId) {
  $(inputId).addEventListener("input", (e) => {
    state.search[tabKey] = e.target.value;
    renderCommands();
  });
  $(filterBarId).querySelectorAll(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filter[tabKey] = btn.dataset.filter;
      $(filterBarId).querySelectorAll(".filter-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderCommands();
    });
  });
}
bindToolbar("general-cmds", "searchInput", "filterBar");
bindToolbar("mod-cmds", "searchInputMod", "filterBarMod");

/* ---------- Aliases chips ---------- */

function renderAliases() {
  $("aliasChips").innerHTML = state.aliasesDraft
    .map((alias, idx) => `<span class="chip">${escapeHtml(alias)}<button type="button" data-alias-index="${idx}" aria-label="Remove">×</button></span>`)
    .join("");
}

$("aliasChips").addEventListener("click", (e) => {
  const idx = e.target?.dataset?.aliasIndex;
  if (idx === undefined) return;
  state.aliasesDraft.splice(Number(idx), 1);
  renderAliases();
});

const aliasInput = $("aliasInput");
aliasInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === ",") {
    e.preventDefault();
    addAliasFromInput();
  }
});

function addAliasFromInput() {
  const val = aliasInput.value.trim().replace(/^\/+/, "").toLowerCase();
  if (val && !state.aliasesDraft.includes(val)) {
    state.aliasesDraft.push(val);
    renderAliases();
  }
  aliasInput.value = "";
}

/* ---------- Modal ---------- */

const editModal = $("editModal");

async function openEditModal(name) {
  if (!state.me?.authenticated) {
    notify("Login with Discord to change settings.", true);
    return;
  }
  const cmd = state.commands.find((c) => c.name === name);
  if (!cmd) return;
  state.editingName = name;
  state.aliasesDraft = [...(cmd.aliases || [])];

  if (!state.roles.length && !state.channels.length && state.guildId) {
    await loadGuildRolesAndChannels();
  }

  $("modalTitle").textContent = `Edit /${name}`;
  renderAliases();
  aliasInput.value = "";

  state.pickers.pickerEnabledRoles.setSelected(cmd.enabled_roles || []);
  state.pickers.pickerDisabledRoles.setSelected(cmd.disabled_roles || []);
  state.pickers.pickerEnabledChannels.setSelected(cmd.enabled_channels || []);
  state.pickers.pickerDisabledChannels.setSelected(cmd.disabled_channels || []);

  $("modalAutoDeleteBot").checked = Boolean(cmd.auto_delete_bot_reply);
  $("modalAutoDeleteCmd").checked = Boolean(cmd.auto_delete_command_message);
  $("modalAdminOnly").checked = Boolean(cmd.admin_only);

  editModal.classList.remove("hidden");
}

function closeModal() {
  editModal.classList.add("hidden");
  state.editingName = null;
}

$("closeModalBtn").addEventListener("click", closeModal);
$("cancelModalBtn").addEventListener("click", closeModal);
editModal.addEventListener("click", (e) => {
  if (e.target === editModal) closeModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !editModal.classList.contains("hidden")) closeModal();
});

$("editCmdForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = state.editingName;
  const cmd = state.commands.find((c) => c.name === name);
  if (!cmd) return;

  addAliasFromInput();
  const payload = toPayload(cmd, {
    admin_only: $("modalAdminOnly").checked,
    aliases: [...state.aliasesDraft],
    enabled_roles: state.pickers.pickerEnabledRoles.getSelected(),
    disabled_roles: state.pickers.pickerDisabledRoles.getSelected(),
    enabled_channels: state.pickers.pickerEnabledChannels.getSelected(),
    disabled_channels: state.pickers.pickerDisabledChannels.getSelected(),
    auto_delete_bot_reply: $("modalAutoDeleteBot").checked,
    auto_delete_command_message: $("modalAutoDeleteCmd").checked,
  });

  try {
    const updated = await saveCommandField(name, payload);
    Object.assign(cmd, updated);
    renderCommands();
    closeModal();
    pushRecent(`/${name} settings saved`);
    notify(`Saved settings for /${name}`);
  } catch (err) {
    notify(err.message, true);
  }
});

$("resetModalBtn").addEventListener("click", async () => {
  const name = state.editingName;
  if (!name) return;
  try {
    if (!state.guildId) throw new Error("Select a server first.");
    const updated = await apiFetch(`/api/commands/${encodeURIComponent(name)}/reset`, {
      method: "POST",
      body: JSON.stringify({ guildId: String(state.guildId) }),
    });
    const cmd = state.commands.find((c) => c.name === name);
    Object.assign(cmd, updated);
    renderCommands();
    closeModal();
    pushRecent(`/${name} reset to defaults`);
    notify(`/${name} reset to defaults`);
  } catch (err) {
    notify(err.message, true);
  }
});

/* ---------- Tickets ---------- */

const TICKET_ACTION_KEYS = ["claim", "close", "delete", "add_users", "copy", "reminder"];
const TICKET_TIMEZONES = [
  "UTC", "Africa/Cairo", "Asia/Riyadh", "Asia/Dubai", "Europe/London", "Europe/Berlin",
  "Europe/Paris", "America/New_York", "America/Los_Angeles", "Asia/Kolkata", "Asia/Tokyo", "Australia/Sydney",
];

function emptyTickets() {
  return {
    loaded: false,
    permissions: { admin: {}, user: {} },
    settings: {
      use_embed: true,
      panel_message: "",
      panel_color: "#5865f2",
      close_on_leave: false,
      working_hours: { enabled: false, start: "09:00", end: "17:00", timezone: "UTC" },
    },
    panelChannelId: "",
    panelCategoryIds: [],
    categories: [],
    savedCats: {},
    ticketsCount: 0,
    panelPublished: false,
    schedule: { open: true, nextOpenAt: null },
    newName: "",
    newChannelId: "",
    newDisplay: "button",
    catSearch: "",
    catFilter: "all",
    ordering: false,
  };
}

function ticketCatSnapshot(cat) {
  return JSON.stringify({
    name: String(cat.name ?? ""),
    channel_id: String(cat.channel_id ?? ""),
    log_channel_id: String(cat.log_channel_id ?? ""),
    admin_roles: (cat.admin_roles || []).map(String).slice().sort(),
    display_type: String(cat.display_type ?? "button"),
    description: String(cat.description ?? ""),
    emoji: String(cat.emoji ?? ""),
    embed_enabled: Boolean(cat.embed_enabled),
    embed_color: String(cat.embed_color ?? ""),
  });
}

function ticketsFromServer(data) {
  const s = data.settings || {};
  const wh = s.working_hours || {};
  const panel = s.panel || {};
  const categories = (data.categories || []).map((c) => ({
    ...c,
    admin_roles: Array.isArray(c.admin_roles) ? c.admin_roles.map(String) : [],
    embed_enabled: c.embed_enabled !== false,
  }));
  const savedCats = {};
  for (const c of categories) savedCats[c.id] = ticketCatSnapshot(c);
  const schedule = data.schedule && typeof data.schedule === "object" ? data.schedule : {};
  return {
    loaded: true,
    permissions: {
      admin: { ...(data.permissions?.admin || {}) },
      user: { ...(data.permissions?.user || {}) },
    },
    settings: {
      use_embed: s.use_embed !== false,
      panel_message: s.panel_message || "",
      panel_color: s.panel_color || "#5865f2",
      close_on_leave: Boolean(s.close_on_leave),
      working_hours: {
        enabled: Boolean(wh.enabled),
        start: wh.start || "09:00",
        end: wh.end || "17:00",
        timezone: wh.timezone || "UTC",
      },
    },
    panelChannelId: panel.channel_id || "",
    panelCategoryIds: Array.isArray(panel.category_ids) ? panel.category_ids.map(String) : [],
    categories,
    savedCats,
    ticketsCount: Object.keys(data.tickets || {}).length,
    panelPublished: Boolean(data.panelSummary?.posted),
    schedule: {
      open: schedule.open !== false,
      nextOpenAt: schedule.nextOpenAt || null,
    },
    newName: "",
    newChannelId: "",
    newDisplay: "button",
    catSearch: "",
    catFilter: "all",
    ordering: false,
  };
}

async function loadTickets() {
  if (!state.guildId) {
    state.tickets = emptyTickets();
    renderTickets();
    return;
  }
  try {
    const data = await apiFetch(`/api/guilds/${encodeURIComponent(String(state.guildId))}/tickets`);
    state.tickets = ticketsFromServer(data);
  } catch (err) {
    state.tickets = emptyTickets();
    state.tickets.loadError = err.message || "Could not load ticket settings.";
    notify(`Tickets: ${err.message}`, true);
  }
  renderTickets();
}

// Apply a server response. Drafts from other cards stay until they are saved or published.
function applyTicketData(data, { authoritative = false } = {}) {
  const prev = state.tickets;
  const next = ticketsFromServer(data);
  if (!authoritative) {
    next.settings = prev.settings;
    next.panelChannelId = prev.panelChannelId;
    next.panelCategoryIds = prev.panelCategoryIds.slice();
    next.newName = prev.newName;
    next.newChannelId = prev.newChannelId;
    next.newDisplay = prev.newDisplay;
    next.catSearch = prev.catSearch;
    next.catFilter = prev.catFilter;
  }
  state.tickets = next;
  renderTickets();
}

function ticketGuard() {
  if (!state.me?.authenticated) {
    notify(dt("tickets.loginNeeded"), true);
    return false;
  }
  if (!state.guildId) {
    notify(dt("tickets.pickServer"), true);
    return false;
  }
  return true;
}

function ticketChannelOptions(list, selected, emptyLabel) {
  const sel = String(selected || "");
  let found = !sel;
  let html = `<option value="">${escapeHtml(emptyLabel)}</option>`;
  for (const c of list) {
    const id = String(c.id);
    if (id === sel) found = true;
    html += `<option value="${escapeHtml(id)}" ${id === sel ? "selected" : ""}>${channelPrefix(c.type)} ${escapeHtml(c.name)}</option>`;
  }
  if (!found) html += `<option value="${escapeHtml(sel)}" selected>Channel ${escapeHtml(sel)}</option>`;
  return html;
}

function ticketTimezoneOptions(selected) {
  const list = TICKET_TIMEZONES.includes(selected) ? TICKET_TIMEZONES : [selected, ...TICKET_TIMEZONES];
  return list.map((tz) => `<option value="${escapeHtml(tz)}" ${tz === selected ? "selected" : ""}>${escapeHtml(tz)}</option>`).join("");
}

function ticketColorRow(kind, catId, value) {
  const valid = logColorValid(value);
  const color = valid ? normalizeLogHex(value) : "#64748b";
  const idAttr = catId ? ` data-cat="${escapeHtml(catId)}"` : "";
  return `<div class="log-color-row">
    <span class="log-preview" style="background:${color}"><i>${valid ? color : "—"}</i></span>
    <input class="log-hex" data-tk-input="${kind}"${idAttr} type="text" value="${escapeHtml(value || "")}" placeholder="#5865F2" maxlength="7" spellcheck="false" />
    <label class="log-picker"><input type="color" data-tk-color="${kind}"${idAttr} value="${color}" /><span>◉</span></label>
  </div>`;
}

// "none" when no category channel is set, "missing" when the channel is gone, "" when it is fine.
function ticketChannelMissing(cat) {
  if (!cat.channel_id) return "none";
  if (state.channelStatus !== "ready") return "";
  const found = (state.channels || []).some((c) => String(c.id) === String(cat.channel_id) && c.type === 4);
  return found ? "" : "missing";
}

function ticketRoleById(id) {
  return (state.roles || []).find((r) => String(r.id) === String(id)) || null;
}

function ticketRoleChipsHtml(cat, readOnly) {
  const ids = (cat.admin_roles || []).map(String);
  if (!ids.length) {
    return `<span class="tk-role-none">${escapeHtml(dt("tickets.roles.none"))}</span>`;
  }
  return ids
    .map((id) => {
      const role = ticketRoleById(id);
      const label = role ? `@${role.name}` : dt("tickets.roles.removed", { id });
      const dot = role
        ? `<span class="role-dot" style="background:${hexColor(role.color)}"></span>`
        : `<span class="role-dot missing"></span>`;
      const remove = readOnly
        ? ""
        : `<button type="button" data-tk-btn="remove-role" data-cat="${escapeHtml(cat.id)}" data-role="${escapeHtml(id)}" aria-label="Remove">×</button>`;
      return `<span class="tk-role-chip ${role ? "" : "missing"}">${dot}${escapeHtml(label)}${remove}</span>`;
    })
    .join("");
}

// Staff role picker for one category. Shows loading, error, empty and ready states.
function ticketRolePickerHtml(cat, readOnly, id) {
  const chips = `<div class="tk-role-chips" data-tk-role-chips>${ticketRoleChipsHtml(cat, readOnly)}</div>`;
  const status = state.roleStatus;
  if (status === "loading") {
    return `<div class="tk-role-field">${chips}<div class="tk-role-state"><span class="tk-spinner"></span>${escapeHtml(dt("tickets.roles.loading"))}</div></div>`;
  }
  if (status === "error") {
    return `<div class="tk-role-field">${chips}<div class="tk-role-state error"><span>${escapeHtml(dt("tickets.roles.error", { msg: state.rolesError || "" }))}</span><button class="btn secondary small" type="button" data-tk-btn="retry-roles" ${readOnly ? "disabled" : ""}>${escapeHtml(dt("tickets.roles.retry"))}</button></div></div>`;
  }
  const roles = state.roles || [];
  if (!roles.length) {
    if (status !== "ready") {
      return `<div class="tk-role-field">${chips}<div class="tk-role-state"><span class="tk-spinner"></span>${escapeHtml(dt("tickets.roles.loading"))}</div></div>`;
    }
    return `<div class="tk-role-field">${chips}<div class="tk-role-state"><span>${escapeHtml(dt("tickets.roles.empty"))}</span><button class="btn secondary small" type="button" data-tk-btn="retry-roles" ${readOnly ? "disabled" : ""}>${escapeHtml(dt("tickets.roles.retry"))}</button></div></div>`;
  }
  const selected = new Set((cat.admin_roles || []).map(String));
  const controls = readOnly
    ? ""
    : `<div class="tk-role-controls">
        <button class="btn secondary small" type="button" data-tk-btn="toggle-roles" data-cat="${id}">${escapeHtml(dt("tickets.roles.choose"))}</button>
        <span class="hint" data-tk-role-count>${escapeHtml(dt("tickets.roles.count", { n: selected.size }))}</span>
      </div>
      <div class="tk-role-panel hidden" data-tk-role-panel>
        <input class="picker-search" type="search" data-tk-role-search placeholder="${escapeHtml(dt("tickets.roles.search"))}" autocomplete="off" />
        <div class="tk-role-list">
          ${roles
            .map((r) => {
              const rid = String(r.id);
              return `<label class="tk-role-item" data-tk-role-name="${escapeHtml(String(r.name).toLowerCase())}">
                <input type="checkbox" data-tk-role-check data-cat="${id}" value="${escapeHtml(rid)}" ${selected.has(rid) ? "checked" : ""} />
                <span class="role-dot" style="background:${hexColor(r.color)}"></span>
                <span>@${escapeHtml(r.name)}</span>
              </label>`;
            })
            .join("")}
        </div>
        <p class="tk-role-nomatch hidden" data-tk-role-nomatch>${escapeHtml(dt("tickets.roles.noMatch"))}</p>
      </div>`;
  return `<div class="tk-role-field">${chips}${controls}</div>`;
}

function syncTicketCatDirty(cat) {
  const card = document.querySelector(`[data-tk-cat="${cat.id}"]`);
  const badge = card?.querySelector("[data-tk-dirty]");
  if (!badge) return;
  const dirty = ticketCatSnapshot(cat) !== (state.tickets.savedCats || {})[cat.id];
  badge.classList.toggle("hidden", !dirty);
}

function syncTicketRoleUi(cat) {
  const card = document.querySelector(`[data-tk-cat="${cat.id}"]`);
  if (!card) return;
  const chips = card.querySelector("[data-tk-role-chips]");
  if (chips) chips.innerHTML = ticketRoleChipsHtml(cat, false);
  const count = card.querySelector("[data-tk-role-count]");
  if (count) count.textContent = dt("tickets.roles.count", { n: (cat.admin_roles || []).length });
  syncTicketCatDirty(cat);
}

function ticketCategoryCard(cat, readOnly, index, total) {
  const dis = readOnly ? "disabled" : "";
  const id = escapeHtml(cat.id);
  const channels = state.channels || [];
  const textChannels = channels.filter((c) => c.type === 0 || c.type === 5);
  const catChannels = channels.filter((c) => c.type === 4);
  const option = (value, label) => `<option value="${value}" ${cat.display_type === value ? "selected" : ""}>${escapeHtml(label)}</option>`;
  const missing = ticketChannelMissing(cat);
  const staffCount = (cat.admin_roles || []).length;
  const dirty = ticketCatSnapshot(cat) !== (state.tickets.savedCats || {})[cat.id];
  const busy = Boolean(state.tickets.ordering);
  const badges = [
    `<span class="badge brand">${escapeHtml(dt(cat.display_type === "select" ? "tickets.cats.displaySelect" : "tickets.cats.displayButton"))}</span>`,
    missing === "none"
      ? `<span class="badge admin">${escapeHtml(dt("tickets.cats.issueNoChannel"))}</span>`
      : missing === "missing"
        ? `<span class="badge admin">${escapeHtml(dt("tickets.cats.channelMissing"))}</span>`
        : "",
    `<span class="badge ${staffCount ? "ok" : ""}">${escapeHtml(staffCount ? dt("tickets.cats.staffCount", { n: staffCount }) : dt("tickets.cats.noStaff"))}</span>`,
    `<span class="badge admin ${dirty ? "" : "hidden"}" data-tk-dirty="${id}">${escapeHtml(dt("tickets.cats.unsaved"))}</span>`,
  ].join("");
  return `<article class="ticket-cat" data-tk-cat="${id}">
    <div class="ticket-cat-head">
      <div class="tk-cat-main">
        <span class="tk-cat-emoji">${escapeHtml(cat.emoji || "🎫")}</span>
        <b class="tk-cat-title">${escapeHtml(cat.name || "—")}</b>
        <div class="tk-cat-badges">${badges}</div>
      </div>
      <div class="tk-cat-actions">
        <button class="icon-btn tk-icon-btn" type="button" data-tk-btn="move-up" data-cat="${id}" title="${escapeHtml(dt("tickets.cats.moveUp"))}" aria-label="${escapeHtml(dt("tickets.cats.moveUp"))}" ${index === 0 || busy ? "disabled" : ""}>↑</button>
        <button class="icon-btn tk-icon-btn" type="button" data-tk-btn="move-down" data-cat="${id}" title="${escapeHtml(dt("tickets.cats.moveDown"))}" aria-label="${escapeHtml(dt("tickets.cats.moveDown"))}" ${index === total - 1 || busy ? "disabled" : ""}>↓</button>
        <button class="btn ghost small danger-text" type="button" data-tk-btn="delete-cat" data-cat="${id}" ${dis}>${escapeHtml(dt("tickets.cats.delete"))}</button>
      </div>
    </div>
    <p class="tk-sub">${escapeHtml(dt("tickets.sub.details"))}</p>
    <div class="ticket-grid-2">
      <div class="field">
        <label>${escapeHtml(dt("tickets.cats.name"))}</label>
        <input type="text" data-tk-cat-field="name" data-cat="${id}" value="${escapeHtml(cat.name)}" maxlength="80" ${dis} />
      </div>
      <div class="field">
        <label>${escapeHtml(dt("tickets.cats.display"))}</label>
        <select data-tk-cat-field="display_type" data-cat="${id}" ${dis}>
          ${option("button", dt("tickets.cats.displayButton"))}
          ${option("select", dt("tickets.cats.displaySelect"))}
        </select>
      </div>
    </div>
    <p class="tk-sub">${escapeHtml(dt("tickets.sub.channels"))}</p>
    <div class="ticket-grid-2">
      <div class="field">
        <label>${escapeHtml(dt("tickets.cats.channel"))}</label>
        <select data-tk-cat-field="channel_id" data-cat="${id}" ${dis}>${ticketChannelOptions(catChannels, cat.channel_id, dt("tickets.cats.noChannel"))}</select>
        <p class="hint">${escapeHtml(dt("tickets.cats.channelHint"))}</p>
      </div>
      <div class="field">
        <label>${escapeHtml(dt("tickets.cats.log"))}</label>
        <select data-tk-cat-field="log_channel_id" data-cat="${id}" ${dis}>${ticketChannelOptions(textChannels, cat.log_channel_id, dt("tickets.cats.noLog"))}</select>
        <p class="hint">${escapeHtml(dt("tickets.cats.logHint"))}</p>
      </div>
    </div>
    <p class="tk-sub">${escapeHtml(dt("tickets.sub.staff"))}</p>
    <div class="ticket-grid-2">
      <div class="field ticket-span-2">
        <label>${escapeHtml(dt("tickets.cats.adminRoles"))}</label>
        ${ticketRolePickerHtml(cat, readOnly, id)}
        <p class="hint">${escapeHtml(dt("tickets.cats.adminRolesHint"))}</p>
      </div>
      <div class="field">
        <label>${escapeHtml(dt("tickets.cats.emoji"))}</label>
        <input type="text" data-tk-cat-field="emoji" data-cat="${id}" value="${escapeHtml(cat.emoji || "")}" maxlength="64" placeholder="🎫" ${dis} />
        <p class="hint">${escapeHtml(dt("tickets.cats.emojiHint"))}</p>
      </div>
      <div class="field">
        <label>${escapeHtml(dt("tickets.cats.color"))}</label>
        ${ticketColorRow("cat-color", cat.id, cat.embed_color || "#5865f2")}
      </div>
      <div class="field ticket-span-2">
        <label>${escapeHtml(dt("tickets.cats.description"))}</label>
        <input type="text" data-tk-cat-field="description" data-cat="${id}" value="${escapeHtml(cat.description || "")}" maxlength="100" ${dis} />
        <p class="hint">${escapeHtml(dt("tickets.cats.descriptionHint"))}</p>
      </div>
    </div>
    <div class="behavior-grid" style="margin-top:10px">
      <div class="behavior-item">
        <div><span>${escapeHtml(dt("tickets.cats.useEmbed"))}</span><small>${escapeHtml(dt("tickets.cats.useEmbedHint"))}</small></div>
        <label class="switch"><input type="checkbox" data-tk-cat-field="embed_enabled" data-cat="${id}" ${cat.embed_enabled ? "checked" : ""} ${dis} /><span class="slider"></span></label>
      </div>
    </div>
    <div class="settings-actions">
      <button class="btn primary small" type="button" data-tk-btn="save-cat" data-cat="${id}" ${dis}>${escapeHtml(dt("tickets.cats.save"))}</button>
    </div>
  </article>`;
}

function applyTicketCatFilter() {
  const t = state.tickets;
  const q = String(t.catSearch || "").trim().toLowerCase();
  const filter = t.catFilter || "all";
  let shown = 0;
  document.querySelectorAll("#ticketsBody [data-tk-cat]").forEach((card) => {
    const cat = ticketCat(card.dataset.tkCat);
    if (!cat) return;
    const hay = `${cat.name} ${cat.description || ""} ${cat.emoji || ""}`.toLowerCase();
    let ok = !q || hay.includes(q);
    if (ok && filter === "button") ok = cat.display_type !== "select";
    if (ok && filter === "select") ok = cat.display_type === "select";
    if (ok && filter === "issues") ok = Boolean(ticketChannelMissing(cat));
    card.classList.toggle("is-hidden", !ok);
    if (ok) shown += 1;
  });
  const empty = document.querySelector("#ticketsBody [data-tk-filter-empty]");
  if (empty) empty.classList.toggle("hidden", shown > 0 || !state.tickets.categories.length);
}

function renderTickets() {
  const el = $("ticketsBody");
  if (!el) return;
  const t = state.tickets;
  const readOnly = !state.me?.authenticated;
  const dis = readOnly ? "disabled" : "";
  $("countTickets").textContent = String(t.ticketsCount || 0);
  $("ticketsCategoryCount").textContent = dt("tickets.catCount", { n: t.categories.length });
  renderOverview();
  $("ticketsOpenCount").textContent = dt("tickets.openCount", { n: t.ticketsCount || 0 });
  const ro = $("ticketsReadOnly");
  if (ro) {
    ro.textContent = readOnly ? dt("tickets.readOnly") : "";
    ro.classList.toggle("hidden", !readOnly);
  }
  const wh = t.settings.working_hours;
  const scheduleLabel = !wh.enabled
    ? dt("tickets.schedule.always")
    : t.schedule.open
      ? dt("tickets.schedule.open")
      : dt("tickets.schedule.closed");
  const scheduleBadge = $("ticketsSchedule");
  if (scheduleBadge) {
    scheduleBadge.textContent = scheduleLabel;
    scheduleBadge.className = `badge ${wh.enabled && !t.schedule.open ? "admin" : "ok"} ${t.loaded && state.guildId ? "" : "hidden"}`;
  }
  const panelBadge = $("ticketsPanelBadge");
  if (panelBadge) {
    panelBadge.textContent = dt(t.panelPublished ? "tickets.panel.published" : "tickets.panel.notPublished");
    panelBadge.className = `badge ${t.panelPublished ? "ok" : ""} ${t.loaded && state.guildId ? "" : "hidden"}`;
  }
  if (!state.guildId) {
    el.innerHTML = `<div class="empty-state">${escapeHtml(dt(readOnly ? "tickets.loginNeeded" : "tickets.pickServer"))}</div>`;
    return;
  }
  if (!t.loaded) {
    el.innerHTML = t.loadError
      ? `<div class="empty-state"><p>${escapeHtml(dt("tickets.loadError", { msg: t.loadError }))}</p><button class="btn secondary small" type="button" data-tk-btn="reload">${escapeHtml(dt("tickets.roles.retry"))}</button></div>`
      : `<div class="empty-state small"><span class="tk-spinner"></span>${escapeHtml(dt("tickets.loading"))}</div>`;
    return;
  }

  const channels = state.channels || [];
  const textChannels = channels.filter((c) => c.type === 0 || c.type === 5);
  const catChannels = channels.filter((c) => c.type === 4);
  const buttonCats = t.categories.filter((c) => c.display_type !== "select").length;
  const issueCats = t.categories.filter((c) => Boolean(ticketChannelMissing(c))).length;
  const opensAt = wh.enabled && !t.schedule.open && t.schedule.nextOpenAt
    ? dt("tickets.schedule.opensAt", { time: new Date(t.schedule.nextOpenAt).toLocaleString(state.dashLang || "en") })
    : "";

  const statsCard = `<section class="ticket-stats">
    <div class="ticket-stat"><small>${escapeHtml(dt("tickets.summary.categories"))}</small><b>${t.categories.length}</b></div>
    <div class="ticket-stat"><small>${escapeHtml(dt("tickets.summary.open"))}</small><b>${t.ticketsCount || 0}</b></div>
    <div class="ticket-stat"><small>${escapeHtml(dt("tickets.summary.panel"))}</small><b class="${t.panelPublished ? "ok" : "muted"}">${escapeHtml(dt(t.panelPublished ? "tickets.panel.published" : "tickets.panel.notPublished"))}</b></div>
    <div class="ticket-stat"><small>${escapeHtml(dt("tickets.summary.schedule"))}</small><b class="${wh.enabled && !t.schedule.open ? "warn" : "ok"}">${escapeHtml(scheduleLabel)}</b>${opensAt ? `<span>${escapeHtml(opensAt)}</span>` : ""}</div>
  </section>
  <div class="ticket-jumps">
    <button class="btn ghost small" type="button" data-tk-jump="tkPanel">${escapeHtml(dt("tickets.jump.panel"))}</button>
    <button class="btn ghost small" type="button" data-tk-jump="tkCats">${escapeHtml(dt("tickets.jump.cats"))}</button>
    <button class="btn ghost small" type="button" data-tk-jump="tkPerms">${escapeHtml(dt("tickets.jump.perms"))}</button>
    <button class="btn ghost small" type="button" data-tk-jump="tkSettings">${escapeHtml(dt("tickets.jump.settings"))}</button>
  </div>`;

  const panelCard = `<section class="panel-card" id="tkPanel">
    <div class="panel-head">
      <h3>${escapeHtml(dt("tickets.panel.title"))}</h3>
      <span class="badge ${t.panelPublished ? "ok" : ""}">${escapeHtml(dt(t.panelPublished ? "tickets.panel.published" : "tickets.panel.notPublished"))}</span>
    </div>
    <p class="panel-desc">${escapeHtml(dt("tickets.panel.desc"))}</p>
    <div class="ticket-grid-2">
      <div class="field">
        <label>${escapeHtml(dt("tickets.panel.channel"))}</label>
        <select data-tk-select="panel-channel" ${dis}>${ticketChannelOptions(textChannels, t.panelChannelId, dt("tickets.panel.chooseChannel"))}</select>
        <p class="hint">${escapeHtml(dt("tickets.panel.channelHint"))}</p>
      </div>
      <div class="field">
        <label>${escapeHtml(dt("tickets.panel.color"))}</label>
        ${ticketColorRow("panel-color", "", t.settings.panel_color)}
      </div>
    </div>
    <div class="field" style="margin-top:12px">
      <label>${escapeHtml(dt("tickets.panel.categories"))}</label>
      <div class="ticket-check-list">
        ${t.categories.length
          ? t.categories
              .map(
                (c) => `<label class="checkbox-row ticket-check"><input type="checkbox" data-tk-check="panel-cat" value="${escapeHtml(c.id)}" ${t.panelCategoryIds.includes(c.id) ? "checked" : ""} ${dis} /><span>${escapeHtml(c.emoji ? `${c.emoji} ` : "")}${escapeHtml(c.name)}</span><small class="badge">${escapeHtml(dt(c.display_type === "select" ? "tickets.cats.displaySelect" : "tickets.cats.displayButton"))}</small></label>`,
              )
              .join("")
          : `<p class="hint">${escapeHtml(dt("tickets.panel.noCategories"))}</p>`}
      </div>
    </div>
    <div class="field" style="margin-top:12px">
      <label>${escapeHtml(dt("tickets.panel.message"))}</label>
      <textarea data-tk-input="panel-message" rows="3" maxlength="2000" ${dis}>${escapeHtml(t.settings.panel_message)}</textarea>
      <p class="hint">${escapeHtml(dt("tickets.panel.messageHint"))}</p>
    </div>
    <div class="behavior-grid" style="margin-top:10px">
      <div class="behavior-item">
        <div><span>${escapeHtml(dt("tickets.panel.useEmbed"))}</span><small>${escapeHtml(dt("tickets.panel.useEmbedHint"))}</small></div>
        <label class="switch"><input type="checkbox" data-tk-check="use-embed" ${t.settings.use_embed ? "checked" : ""} ${dis} /><span class="slider"></span></label>
      </div>
    </div>
    <div class="settings-actions">
      <button class="btn primary small" type="button" data-tk-btn="publish" ${dis}>${escapeHtml(dt(t.panelPublished ? "tickets.panel.republish" : "tickets.panel.publish"))}</button>
    </div>
  </section>`;

  const settingsCard = `<section class="panel-card" id="tkSettings">
    <div class="panel-head"><h3>${escapeHtml(dt("tickets.settings.title"))}</h3></div>
    <p class="panel-desc">${escapeHtml(dt("tickets.settings.desc"))}</p>
    <div class="behavior-grid">
      <div class="behavior-item">
        <div><span>${escapeHtml(dt("tickets.settings.closeOnLeave"))}</span><small>${escapeHtml(dt("tickets.settings.closeOnLeaveHint"))}</small></div>
        <label class="switch"><input type="checkbox" data-tk-check="close-on-leave" ${t.settings.close_on_leave ? "checked" : ""} ${dis} /><span class="slider"></span></label>
      </div>
      <div class="behavior-item">
        <div><span>${escapeHtml(dt("tickets.settings.workingHours"))}</span><small>${escapeHtml(dt("tickets.settings.workingHoursHint"))}</small></div>
        <label class="switch"><input type="checkbox" data-tk-check="wh-enabled" ${wh.enabled ? "checked" : ""} ${dis} /><span class="slider"></span></label>
      </div>
    </div>
    <div class="ticket-hours ${wh.enabled ? "" : "hidden"}" data-tk-hours>
      <div class="field">
        <label>${escapeHtml(dt("tickets.settings.start"))}</label>
        <input type="time" data-tk-input="wh-start" value="${escapeHtml(wh.start)}" ${dis} />
      </div>
      <div class="field">
        <label>${escapeHtml(dt("tickets.settings.end"))}</label>
        <input type="time" data-tk-input="wh-end" value="${escapeHtml(wh.end)}" ${dis} />
      </div>
      <div class="field">
        <label>${escapeHtml(dt("tickets.settings.timezone"))}</label>
        <select data-tk-select="wh-tz" ${dis}>${ticketTimezoneOptions(wh.timezone)}</select>
      </div>
    </div>
    <div class="settings-actions">
      <button class="btn primary small" type="button" data-tk-btn="save-settings" ${dis}>${escapeHtml(dt("tickets.settings.save"))}</button>
    </div>
  </section>`;

  const permCol = (group) => `<div class="perm-col">
      <h4>${escapeHtml(dt(`tickets.perms.${group}`))}</h4>
      <p class="hint">${escapeHtml(dt(`tickets.perms.${group}Hint`))}</p>
      ${TICKET_ACTION_KEYS.map(
        (a) => `<div class="behavior-item">
          <div><span>${escapeHtml(dt(`tickets.act.${a}`))}</span><small>${escapeHtml(dt(`tickets.act.${a}Desc`))}</small></div>
          <label class="switch"><input type="checkbox" data-tk-check="perm" data-group="${group}" data-action="${a}" ${t.permissions[group]?.[a] ? "checked" : ""} ${dis} /><span class="slider"></span></label>
        </div>`,
      ).join("")}
    </div>`;
  const permsCard = `<section class="panel-card" id="tkPerms">
    <div class="panel-head"><h3>${escapeHtml(dt("tickets.perms.title"))}</h3></div>
    <p class="panel-desc">${escapeHtml(dt("tickets.perms.desc"))}</p>
    <div class="perm-grid">${permCol("admin")}${permCol("user")}</div>
    <div class="settings-actions">
      <button class="btn primary small" type="button" data-tk-btn="save-perms" ${dis}>${escapeHtml(dt("tickets.perms.save"))}</button>
    </div>
  </section>`;

  const filterBtn = (key, label) =>
    `<button class="filter-btn ${t.catFilter === key ? "active" : ""}" type="button" data-tk-filter="${key}">${escapeHtml(label)}</button>`;
  const catsCard = `<section class="panel-card" id="tkCats">
    <div class="panel-head">
      <h3>${escapeHtml(dt("tickets.cats.title"))}</h3>
      <span class="badge ${t.ordering ? "admin" : ""}">${escapeHtml(t.ordering ? dt("tickets.cats.reordering") : dt("tickets.catCount", { n: t.categories.length }))}</span>
    </div>
    <p class="panel-desc">${escapeHtml(dt("tickets.cats.desc"))}</p>
    <div class="ticket-add-row">
      <div class="field">
        <label>${escapeHtml(dt("tickets.cats.newName"))}</label>
        <input type="text" data-tk-input="new-name" value="${escapeHtml(t.newName || "")}" maxlength="80" ${dis} />
      </div>
      <div class="field">
        <label>${escapeHtml(dt("tickets.cats.channel"))}</label>
        <select data-tk-select="new-channel" ${dis}>${ticketChannelOptions(catChannels, t.newChannelId, dt("tickets.cats.noChannel"))}</select>
      </div>
      <div class="field">
        <label>${escapeHtml(dt("tickets.cats.display"))}</label>
        <select data-tk-select="new-display" ${dis}>
          <option value="button" ${t.newDisplay !== "select" ? "selected" : ""}>${escapeHtml(dt("tickets.cats.displayButton"))}</option>
          <option value="select" ${t.newDisplay === "select" ? "selected" : ""}>${escapeHtml(dt("tickets.cats.displaySelect"))}</option>
        </select>
      </div>
      <button class="btn secondary small" type="button" data-tk-btn="add-cat" ${dis}>${escapeHtml(dt("tickets.cats.add"))}</button>
    </div>
    ${t.categories.length
      ? `<div class="ticket-cat-toolbar">
          <div class="search-box">
            <span>⌕</span>
            <input id="ticketCatSearch" type="search" data-tk-search="cat" value="${escapeHtml(t.catSearch || "")}" placeholder="${escapeHtml(dt("tickets.cats.search"))}" autocomplete="off" />
          </div>
          <div class="filters">
            ${filterBtn("all", dt("tickets.cats.filterAll", { n: t.categories.length }))}
            ${filterBtn("button", dt("tickets.cats.filterButton", { n: buttonCats }))}
            ${filterBtn("select", dt("tickets.cats.filterSelect", { n: t.categories.length - buttonCats }))}
            ${filterBtn("issues", dt("tickets.cats.filterIssues", { n: issueCats }))}
          </div>
        </div>`
      : ""}
    <div class="ticket-cats" data-tk-cats>
      ${t.categories.length
        ? t.categories.map((c, i) => ticketCategoryCard(c, readOnly, i, t.categories.length)).join("") +
          `<div class="empty-state small hidden" data-tk-filter-empty>${escapeHtml(dt("tickets.cats.filterEmpty"))}</div>`
        : `<div class="empty-state"><p>${escapeHtml(dt("tickets.cats.empty"))}</p><button class="btn secondary small" type="button" data-tk-btn="focus-new" ${dis}>${escapeHtml(dt("tickets.cats.add"))}</button></div>`}
    </div>
  </section>`;

  el.innerHTML = `<div class="ticket-stack">${statsCard}${panelCard}${catsCard}${permsCard}${settingsCard}</div>`;
  applyTicketCatFilter();
}

function ticketCat(catId) {
  return (state.tickets.categories || []).find((c) => c.id === catId) || null;
}

function applyTicketCatOrder(list, order) {
  const byId = new Map(list.map((c) => [String(c.id), c]));
  const out = [];
  for (const raw of order) {
    const cat = byId.get(String(raw));
    if (cat && !out.includes(cat)) out.push(cat);
  }
  for (const cat of list) if (!out.includes(cat)) out.push(cat);
  return out;
}

async function ticketRequest(path, options = {}) {
  if (!ticketGuard()) return null;
  try {
    return await apiFetch(`/api/guilds/${encodeURIComponent(String(state.guildId))}/tickets${path}`, options);
  } catch (err) {
    notify(err.message, true);
    renderTickets();
    return null;
  }
}

async function retryTicketRoles() {
  if (!state.guildId) return;
  state.roleStatus = "loading";
  state.rolesError = "";
  renderTickets();
  try {
    const roles = await apiFetch(`/api/discord/guilds/${encodeURIComponent(String(state.guildId))}/roles`);
    state.roles = Array.isArray(roles) ? roles : [];
    state.roleStatus = "ready";
  } catch (err) {
    state.roles = [];
    state.roleStatus = "error";
    state.rolesError = err.message || "Server fetch failed.";
    notify(`Roles: ${state.rolesError}`, true);
  }
  Object.values(state.pickers).forEach((p) => p.render());
  renderSettings();
  renderTickets();
}

async function publishTicketPanel() {
  const t = state.tickets;
  if (!ticketGuard()) return;
  if (!t.panelChannelId) return notify(dt("tickets.panel.needChannel"), true);
  if (!t.panelCategoryIds.length) return notify(dt("tickets.panel.needCategories"), true);
  if (!logColorValid(t.settings.panel_color)) return notify(dt("logs.badColor"), true);
  const btn = document.querySelector('[data-tk-btn="publish"]');
  if (btn) {
    btn.disabled = true;
    btn.textContent = dt("tickets.panel.publishing");
  }
  const data = await ticketRequest("/panel", {
    method: "POST",
    body: JSON.stringify({
      channel_id: t.panelChannelId,
      category_ids: t.panelCategoryIds,
      panel_message: t.settings.panel_message,
      use_embed: t.settings.use_embed,
      panel_color: normalizeLogHex(t.settings.panel_color),
    }),
  });
  if (!data) return;
  applyTicketData(data, { authoritative: true });
  pushRecent(dt("tickets.panel.saved"));
  notify(dt("tickets.panel.saved"));
}

async function saveTicketSettings() {
  const t = state.tickets;
  if (!ticketGuard()) return;
  const btn = document.querySelector('[data-tk-btn="save-settings"]');
  if (btn) {
    btn.disabled = true;
    btn.textContent = dt("tickets.settings.saving");
  }
  const data = await ticketRequest("/settings", {
    method: "PUT",
    body: JSON.stringify({
      close_on_leave: t.settings.close_on_leave,
      working_hours: t.settings.working_hours,
    }),
  });
  if (!data) return;
  applyTicketData(data);
  pushRecent(dt("tickets.settings.saved"));
  notify(dt("tickets.settings.saved"));
}

async function saveTicketPermissions() {
  const t = state.tickets;
  if (!ticketGuard()) return;
  const btn = document.querySelector('[data-tk-btn="save-perms"]');
  if (btn) btn.disabled = true;
  const data = await ticketRequest("/settings", {
    method: "PUT",
    body: JSON.stringify({ permissions: t.permissions }),
  });
  if (!data) return;
  applyTicketData(data);
  pushRecent(dt("tickets.perms.saved"));
  notify(dt("tickets.perms.saved"));
}

async function addTicketCategory() {
  const t = state.tickets;
  if (!ticketGuard()) return;
  const name = String(t.newName || "").trim();
  if (!name) return notify(dt("tickets.cats.needName"), true);
  const btn = document.querySelector('[data-tk-btn="add-cat"]');
  if (btn) {
    btn.disabled = true;
    btn.textContent = dt("tickets.cats.adding");
  }
  const data = await ticketRequest("/categories", {
    method: "POST",
    body: JSON.stringify({ name, channel_id: t.newChannelId || "", display_type: t.newDisplay || "button" }),
  });
  if (!data) return;
  const keep = { newName: "", newChannelId: t.newChannelId, newDisplay: t.newDisplay };
  applyTicketData(data);
  Object.assign(state.tickets, keep);
  renderTickets();
  pushRecent(dt("tickets.cats.created"));
  notify(dt("tickets.cats.created"));
}

async function saveTicketCategory(catId) {
  const cat = ticketCat(catId);
  if (!cat) return;
  if (!ticketGuard()) return;
  if (!String(cat.name || "").trim()) return notify(dt("tickets.cats.needName"), true);
  if (!logColorValid(cat.embed_color)) return notify(dt("logs.badColor"), true);
  // Drop staff roles that were deleted from the server. Keep them when the role list failed to load.
  if (state.roleStatus === "ready") {
    const known = new Set((state.roles || []).map((r) => String(r.id)));
    cat.admin_roles = (cat.admin_roles || []).map(String).filter((id) => known.has(id));
  }
  const btn = document.querySelector(`[data-tk-btn="save-cat"][data-cat="${catId}"]`);
  if (btn) {
    btn.disabled = true;
    btn.textContent = dt("tickets.cats.saving");
  }
  const data = await ticketRequest(`/categories/${encodeURIComponent(catId)}`, {
    method: "PUT",
    body: JSON.stringify({
      name: cat.name,
      channel_id: cat.channel_id,
      log_channel_id: cat.log_channel_id,
      admin_roles: cat.admin_roles,
      display_type: cat.display_type,
      description: cat.description,
      emoji: cat.emoji,
      embed_enabled: Boolean(cat.embed_enabled),
      embed_color: normalizeLogHex(cat.embed_color),
    }),
  });
  if (!data) return;
  applyTicketData(data);
  pushRecent(dt("tickets.cats.saved"));
  notify(dt("tickets.cats.saved"));
}

async function moveTicketCategory(catId, delta) {
  if (!ticketGuard()) return;
  if (state.tickets.ordering) return;
  const original = state.tickets.categories.slice();
  const index = original.findIndex((c) => c.id === catId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= original.length) return;
  const order = original.map((c) => c.id);
  [order[index], order[target]] = [order[target], order[index]];
  state.tickets.ordering = true;
  state.tickets.categories = applyTicketCatOrder(original, order);
  renderTickets();
  try {
    const data = await apiFetch(`/api/guilds/${encodeURIComponent(String(state.guildId))}/tickets/categories/order`, {
      method: "PUT",
      body: JSON.stringify({ order }),
    });
    state.tickets.ordering = false;
    applyTicketData(data);
    notify(dt("tickets.cats.reordered"));
  } catch (err) {
    state.tickets.ordering = false;
    state.tickets.categories = original;
    notify(err.message, true);
    renderTickets();
  }
}

async function deleteTicketCategory(catId) {
  const cat = ticketCat(catId);
  if (!cat) return;
  if (!ticketGuard()) return;
  if (!window.confirm(dt("tickets.cats.confirmDelete"))) return;
  const data = await ticketRequest(`/categories/${encodeURIComponent(catId)}`, { method: "DELETE" });
  if (!data) return;
  state.tickets.panelCategoryIds = state.tickets.panelCategoryIds.filter((id) => id !== catId);
  applyTicketData(data);
  pushRecent(dt("tickets.cats.deleted"));
  notify(dt("tickets.cats.deleted"));
}

function syncTicketColorPreview(input) {
  const kind = input?.dataset?.tkInput || input?.dataset?.tkColor;
  if (!kind) return;
  const card = input.closest("[data-tk-cat]");
  const scope = card || $("ticketsBody");
  const value = input.value;
  const valid = logColorValid(value);
  const color = valid ? normalizeLogHex(value) : "#64748b";
  const preview = input.closest(".log-color-row")?.querySelector(".log-preview");
  if (preview) {
    preview.style.background = color;
    const label = preview.querySelector("i");
    if (label) label.textContent = valid ? color : "—";
  }
  const text = scope.querySelector(`[data-tk-input="${kind}"]`);
  const picker = scope.querySelector(`[data-tk-color="${kind}"]`);
  if (text && text !== input && text.value !== value) text.value = value;
  if (picker && picker !== input && valid) picker.value = color;
}

$("ticketsBody").addEventListener("input", (e) => {
  const t = e.target;
  if (!t?.dataset) return;
  const t_ = state.tickets;
  if (t.dataset.tkSearch === "cat") {
    t_.catSearch = t.value;
    applyTicketCatFilter();
    return;
  }
  if (t.hasAttribute("data-tk-role-search")) {
    const panel = t.closest("[data-tk-role-panel]");
    if (!panel) return;
    const q = t.value.trim().toLowerCase();
    let shown = 0;
    panel.querySelectorAll(".tk-role-item").forEach((item) => {
      const match = !q || String(item.dataset.tkRoleName || "").includes(q);
      item.classList.toggle("is-hidden", !match);
      if (match) shown += 1;
    });
    panel.querySelector("[data-tk-role-nomatch]")?.classList.toggle("hidden", shown > 0);
    return;
  }
  if (t.dataset.tkInput === "panel-message") {
    t_.settings.panel_message = t.value;
  } else if (t.dataset.tkInput === "panel-color") {
    t_.settings.panel_color = t.value.trim();
    syncTicketColorPreview(t);
  } else if (t.dataset.tkInput === "wh-start") {
    t_.settings.working_hours.start = t.value;
  } else if (t.dataset.tkInput === "wh-end") {
    t_.settings.working_hours.end = t.value;
  } else if (t.dataset.tkInput === "new-name") {
    t_.newName = t.value;
  } else if (t.dataset.tkInput === "cat-color") {
    const cat = ticketCat(t.dataset.cat);
    if (cat) {
      cat.embed_color = t.value.trim();
      syncTicketColorPreview(t);
      syncTicketCatDirty(cat);
    }
  } else if (t.dataset.tkColor) {
    // Native color pickers.
    if (t.dataset.tkColor === "panel-color") {
      t_.settings.panel_color = String(t.value || "").toLowerCase();
      syncTicketColorPreview(t);
    } else if (t.dataset.tkColor === "cat-color") {
      const cat = ticketCat(t.dataset.cat);
      if (cat) {
        cat.embed_color = String(t.value || "").toLowerCase();
        syncTicketColorPreview(t);
        syncTicketCatDirty(cat);
      }
    }
  } else if (t.dataset.tkCatField && ["name", "description", "emoji"].includes(t.dataset.tkCatField)) {
    const cat = ticketCat(t.dataset.cat);
    if (!cat) return;
    cat[t.dataset.tkCatField] = String(t.value || "");
    syncTicketCatDirty(cat);
    if (t.dataset.tkCatField === "name") {
      const title = document.querySelector(`[data-tk-cat="${cat.id}"] .tk-cat-title`);
      if (title) title.textContent = cat.name || "—";
    }
  }
});

$("ticketsBody").addEventListener("change", (e) => {
  const t = e.target;
  if (!t?.dataset) return;
  const cfg = state.tickets;
  if (t.hasAttribute("data-tk-role-check")) {
    const cat = ticketCat(t.dataset.cat);
    if (!cat) return;
    const rid = String(t.value || "");
    const list = new Set((cat.admin_roles || []).map(String));
    if (t.checked) list.add(rid);
    else list.delete(rid);
    cat.admin_roles = Array.from(list);
    syncTicketRoleUi(cat);
    return;
  }
  if (t.dataset.tkSelect) {
    switch (t.dataset.tkSelect) {
      case "panel-channel": cfg.panelChannelId = String(t.value || ""); break;
      case "wh-tz": cfg.settings.working_hours.timezone = String(t.value || "UTC"); break;
      case "new-channel": cfg.newChannelId = String(t.value || ""); break;
      case "new-display": cfg.newDisplay = t.value === "select" ? "select" : "button"; break;
      default: break;
    }
    return;
  }
  if (t.dataset.tkCheck) {
    switch (t.dataset.tkCheck) {
      case "panel-cat": {
        const id = String(t.value || "");
        const set = new Set(cfg.panelCategoryIds);
        if (t.checked) set.add(id);
        else set.delete(id);
        cfg.panelCategoryIds = [...set];
        break;
      }
      case "use-embed": cfg.settings.use_embed = Boolean(t.checked); break;
      case "close-on-leave": cfg.settings.close_on_leave = Boolean(t.checked); break;
      case "wh-enabled":
        cfg.settings.working_hours.enabled = Boolean(t.checked);
        $("ticketsBody").querySelector("[data-tk-hours]")?.classList.toggle("hidden", !t.checked);
        break;
      case "perm": {
        const group = t.dataset.group === "user" ? "user" : "admin";
        const action = String(t.dataset.action || "");
        if (TICKET_ACTION_KEYS.includes(action)) cfg.permissions[group][action] = Boolean(t.checked);
        break;
      }
      default: break;
    }
    return;
  }
  if (t.dataset.tkCatField) {
    const cat = ticketCat(t.dataset.cat);
    if (!cat) return;
    const prop = t.dataset.tkCatField;
    if (prop === "embed_enabled") {
      cat.embed_enabled = Boolean(t.checked);
    } else if (["name", "channel_id", "log_channel_id", "display_type", "description", "emoji"].includes(prop)) {
      cat[prop] = String(t.value || "");
    }
    syncTicketCatDirty(cat);
  }
});

$("ticketsBody").addEventListener("click", (e) => {
  const jump = e.target.closest("[data-tk-jump]");
  if (jump) {
    $(jump.dataset.tkJump)?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  const filterBtn = e.target.closest("[data-tk-filter]");
  if (filterBtn) {
    state.tickets.catFilter = String(filterBtn.dataset.tkFilter || "all");
    $("ticketsBody")
      .querySelectorAll("[data-tk-filter]")
      .forEach((b) => b.classList.toggle("active", b === filterBtn));
    applyTicketCatFilter();
    return;
  }
  const btn = e.target.closest("[data-tk-btn]");
  if (!btn) return;
  const kind = btn.dataset.tkBtn;
  const catId = btn.dataset.cat || "";
  if (kind === "publish") publishTicketPanel();
  else if (kind === "save-settings") saveTicketSettings();
  else if (kind === "save-perms") saveTicketPermissions();
  else if (kind === "add-cat") addTicketCategory();
  else if (kind === "save-cat") saveTicketCategory(catId);
  else if (kind === "delete-cat") deleteTicketCategory(catId);
  else if (kind === "move-up") moveTicketCategory(catId, -1);
  else if (kind === "move-down") moveTicketCategory(catId, 1);
  else if (kind === "retry-roles") retryTicketRoles();
  else if (kind === "reload") loadTickets();
  else if (kind === "focus-new") {
    const input = $("ticketsBody").querySelector('[data-tk-input="new-name"]');
    if (input) {
      input.scrollIntoView({ behavior: "smooth", block: "center" });
      input.focus();
    }
  } else if (kind === "toggle-roles") {
    const card = btn.closest("[data-tk-cat]");
    const panel = card?.querySelector("[data-tk-role-panel]");
    if (!panel) return;
    const open = panel.classList.toggle("hidden") === false;
    btn.classList.toggle("active", open);
    if (open) {
      const search = panel.querySelector("[data-tk-role-search]");
      if (search) {
        search.value = "";
        search.dispatchEvent(new Event("input", { bubbles: true }));
        search.focus();
      }
    }
  } else if (kind === "remove-role") {
    const cat = ticketCat(catId);
    if (!cat) return;
    const rid = String(btn.dataset.role || "");
    cat.admin_roles = (cat.admin_roles || []).map(String).filter((id) => id !== rid);
    const card = btn.closest("[data-tk-cat]");
    const check = card?.querySelector(`[data-tk-role-check][value="${rid}"]`);
    if (check) check.checked = false;
    syncTicketRoleUi(cat);
  }
});

/* ---------- Leveling ---------- */

const LEVELING_TEXT_TYPES = [0, 5, 15];

function emptyLevelingState() {
  return {
    status: "idle",
    error: "",
    saving: false,
    message: "",
    messageKind: "",
    guildId: "",
    settings: null,
    board: { status: "idle", error: "", users: [], total: 0 },
  };
}

function resetLevelingState() {
  state.leveling = emptyLevelingState();
}

function levelingTextChannels() {
  return (state.channels || []).filter((c) => LEVELING_TEXT_TYPES.includes(Number(c.type)));
}

function applyLevelingPayload(data, guildId = "") {
  const src = data && typeof data === "object" ? data : {};
  state.leveling.guildId = String(guildId || state.guildId || "");
  state.leveling.settings = {
    enabled: Boolean(src.enabled),
    xp_min: Number.isFinite(Number(src.xp_min)) ? Number(src.xp_min) : 15,
    xp_max: Number.isFinite(Number(src.xp_max)) ? Number(src.xp_max) : 25,
    cooldown_seconds: Number.isFinite(Number(src.cooldown_seconds)) ? Number(src.cooldown_seconds) : 60,
    anti_spam: src.anti_spam === undefined ? true : Boolean(src.anti_spam),
    spam_window_seconds: Number.isFinite(Number(src.spam_window_seconds)) ? Number(src.spam_window_seconds) : 10,
    spam_max_messages: Number.isFinite(Number(src.spam_max_messages)) ? Number(src.spam_max_messages) : 5,
    levelup_enabled: src.levelup_enabled === undefined ? true : Boolean(src.levelup_enabled),
    levelup_channel_id: String(src.levelup_channel_id || ""),
    levelup_message: String(src.levelup_message || ""),
    exempt_channels: Array.isArray(src.exempt_channels) ? src.exempt_channels.map(String) : [],
    exempt_roles: Array.isArray(src.exempt_roles) ? src.exempt_roles.map(String) : [],
    reward_roles: Array.isArray(src.reward_roles)
      ? src.reward_roles.map((r) => ({ level: Number(r.level), role_id: String(r.role_id || "") }))
      : [],
  };
  state.leveling.status = "ready";
  state.leveling.error = "";
}

async function loadLeveling({ board = true } = {}) {
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!guildId) {
    resetLevelingState();
    renderLeveling();
    return;
  }
  // Keep the old form data visible while reloading only if the server did not change.
  if (state.leveling.status !== "ready" || state.leveling.guildId !== guildId) {
    resetLevelingState();
    state.leveling.status = "loading";
    renderLeveling();
  }
  try {
    const data = await apiFetch(`/api/guilds/${encodeURIComponent(guildId)}/leveling`);
    if (String(state.guildId) !== guildId) return;
    applyLevelingPayload(data, guildId);
  } catch (err) {
    if (String(state.guildId) !== guildId) return;
    state.leveling.status = "error";
    state.leveling.error = err.message || "Load failed";
    state.leveling.settings = null;
  }
  renderLeveling();
  renderOverview();
  if (board) await loadLevelingBoard();
}

async function loadLevelingBoard() {
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!guildId) return;
  state.leveling.board = { ...state.leveling.board, status: "loading", error: "" };
  renderLeveling();
  try {
    const data = await apiFetch(`/api/guilds/${encodeURIComponent(guildId)}/leveling/leaderboard?limit=50`);
    if (String(state.guildId) !== guildId) return;
    state.leveling.board = {
      status: "ready",
      error: "",
      users: Array.isArray(data.users) ? data.users : [],
      total: Number.isFinite(Number(data.total)) ? Number(data.total) : 0,
    };
  } catch (err) {
    if (String(state.guildId) !== guildId) return;
    state.leveling.board = { status: "error", error: err.message || "Load failed", users: [], total: 0 };
  }
  renderLeveling();
}

function lvChannelLabel(c) {
  return `${channelPrefix(Number(c.type))} ${c.name}`;
}

function lvChannelOptions(selected) {
  const id = String(selected || "");
  const channels = levelingTextChannels();
  let html = `<option value="">${escapeHtml(dt("leveling.sameChannel"))}</option>`;
  html += channels
    .map((c) => `<option value="${escapeHtml(String(c.id))}"${String(c.id) === id ? " selected" : ""}>${escapeHtml(lvChannelLabel(c))}</option>`)
    .join("");
  if (id && !channels.some((c) => String(c.id) === id)) {
    html += `<option value="${escapeHtml(id)}" selected>${escapeHtml(dt("leveling.missingChannel", { id }))}</option>`;
  }
  return html;
}

function lvRoleOptions(selected) {
  const id = String(selected || "");
  const roles = state.roles || [];
  let html = `<option value="">${escapeHtml(dt("leveling.rewardRole"))}…</option>`;
  html += roles
    .map((r) => `<option value="${escapeHtml(String(r.id))}"${String(r.id) === id ? " selected" : ""}>@${escapeHtml(r.name)}</option>`)
    .join("");
  if (id && !roles.some((r) => String(r.id) === id)) {
    html += `<option value="${escapeHtml(id)}" selected>${escapeHtml(dt("leveling.missingRole", { id }))}</option>`;
  }
  return html;
}

function lvExemptChannelsHtml(selected) {
  const chosen = selected || [];
  const channels = levelingTextChannels();
  const rows = channels.map((c) => ({ id: String(c.id), label: lvChannelLabel(c) }));
  for (const id of chosen) {
    if (!rows.some((r) => r.id === String(id))) rows.push({ id: String(id), label: dt("leveling.missingChannel", { id: String(id) }) });
  }
  if (!rows.length) return `<p class="hint">${escapeHtml(dt("leveling.noChannels"))}</p>`;
  return `<div class="lv-checks">${rows
    .map(
      (r) =>
        `<label class="lv-check"><input type="checkbox" data-lv-exempt="channels" value="${escapeHtml(r.id)}"${chosen.map(String).includes(r.id) ? " checked" : ""} /><span>${escapeHtml(r.label)}</span></label>`,
    )
    .join("")}</div>`;
}

function lvExemptRolesHtml(selected) {
  const chosen = selected || [];
  const roles = state.roles || [];
  const rows = roles.map((r) => ({ id: String(r.id), label: `@${r.name}`, color: hexColor(r.color) }));
  for (const id of chosen) {
    if (!rows.some((r) => r.id === String(id))) rows.push({ id: String(id), label: dt("leveling.missingRole", { id: String(id) }), color: "#f59e0b" });
  }
  if (!rows.length) return `<p class="hint">${escapeHtml(dt("leveling.noRoles"))}</p>`;
  return `<div class="lv-checks">${rows
    .map(
      (r) =>
        `<label class="lv-check"><input type="checkbox" data-lv-exempt="roles" value="${escapeHtml(r.id)}"${chosen.map(String).includes(r.id) ? " checked" : ""} /><span class="lv-role-dot" style="background:${escapeHtml(r.color)}"></span><span>${escapeHtml(r.label)}</span></label>`,
    )
    .join("")}</div>`;
}

function renderLeveling() {
  const body = $("levelingBody");
  if (!body) return;
  const lv = state.leveling;
  const setText = (id, text) => {
    const el = $(id);
    if (el) el.textContent = text;
  };
  const ready = lv.status === "ready" && lv.settings;
  const rewardsCount = ready ? (lv.settings.reward_roles || []).length : 0;
  setText("levelingBadge", ready ? dt(lv.settings.enabled ? "leveling.on" : "leveling.off") : "—");
  setText("levelingRewardBadge", ready ? dt("leveling.rewardsBadge", { n: rewardsCount }) : "—");
  const roBadge = $("levelingReadOnly");
  if (roBadge) roBadge.textContent = state.me?.authenticated ? "" : dt("leveling.readOnly");
  setText("countLeveling", ready ? String(rewardsCount) : "0");

  if (!state.guildId) {
    body.innerHTML = `<div class="empty-state small">${escapeHtml(dt("leveling.needServer"))}</div>`;
    return;
  }
  if (lv.status === "loading" && !lv.settings) {
    body.innerHTML = `<div class="empty-state small">${escapeHtml(dt("leveling.loading"))}</div>`;
    return;
  }
  if (lv.status === "error" && !lv.settings) {
    body.innerHTML = `<div class="panel-card"><div class="empty-state small">${escapeHtml(dt("leveling.loadError", { msg: lv.error || "?" }))}</div><div class="settings-actions"><button class="btn secondary small" type="button" data-lv-retry>${escapeHtml(dt("leveling.retry"))}</button></div></div>`;
    return;
  }
  if (!ready) {
    body.innerHTML = `<div class="empty-state small">${escapeHtml(dt("leveling.loading"))}</div>`;
    return;
  }

  const s = lv.settings;
  const ro = state.me?.authenticated ? "" : " disabled";
  const switchRow = (field, titleKey, descKey) => `
    <div class="lv-option-row">
      <div><b>${escapeHtml(dt(titleKey))}</b><small>${escapeHtml(dt(descKey))}</small></div>
      <label class="switch"><input type="checkbox" data-lv-toggle="${field}"${s[field] ? " checked" : ""}${ro} /><span class="slider"></span></label>
    </div>`;

  const rewards = s.reward_roles || [];
  const rewardRows = rewards.length
    ? rewards
        .map(
          (r, i) => `
        <div class="lv-reward-row">
          <input type="number" min="1" max="1000" step="1" data-lv-reward-level="${i}" value="${escapeHtml(String(r.level))}" aria-label="${escapeHtml(dt("leveling.rewardLevel"))}"${ro} />
          <select data-lv-reward-role="${i}" aria-label="${escapeHtml(dt("leveling.rewardRole"))}"${ro}>${lvRoleOptions(r.role_id)}</select>
          <button class="btn ghost small danger-text" type="button" data-lv-reward-remove="${i}" title="${escapeHtml(dt("leveling.remove"))}"${ro}>✕</button>
        </div>`,
        )
        .join("")
    : `<p class="hint">${escapeHtml(dt("leveling.noRewards"))}</p>`;

  let boardHtml = "";
  const board = lv.board || {};
  if (board.status === "loading") {
    boardHtml = `<div class="empty-state small">${escapeHtml(dt("leveling.boardLoading"))}</div>`;
  } else if (board.status === "error") {
    boardHtml = `<div class="empty-state small">${escapeHtml(dt("leveling.boardError", { msg: board.error || "?" }))}</div>`;
  } else if (!board.users || !board.users.length) {
    boardHtml = `<div class="empty-state small">${escapeHtml(dt("leveling.boardEmpty"))}</div>`;
  } else {
    boardHtml = `<div class="lv-board">
      <div class="lv-board-head"><span>${escapeHtml(dt("leveling.colRank"))}</span><span>${escapeHtml(dt("leveling.colMember"))}</span><span>${escapeHtml(dt("leveling.colLevel"))}</span><span>${escapeHtml(dt("leveling.colXp"))}</span><span>${escapeHtml(dt("leveling.colMessages"))}</span></div>
      ${board.users
        .map(
          (u) => `<div class="lv-board-row">
          <span class="lv-rank">#${escapeHtml(String(u.rank))}</span>
          <span class="lv-user">${escapeHtml(dt("leveling.member", { id: String(u.userId) }))}</span>
          <span class="lv-lv">${escapeHtml(dt("leveling.levelValue", { level: u.level }))}</span>
          <span class="lv-xp">${escapeHtml(dt("leveling.xpValue", { xp: Number(u.xp || 0).toLocaleString("en-US") }))}</span>
          <span class="lv-msgs">${escapeHtml(dt("leveling.messagesValue", { n: u.messages || 0 }))}</span>
        </div>`,
        )
        .join("")}
    </div>`;
  }

  const statusText = lv.saving
    ? dt("leveling.saving")
    : lv.message || (board.status === "ready" ? dt("leveling.boardMembers", { n: board.total || 0 }) : "");
  const statusKind = lv.saving ? "saving" : lv.messageKind || "";

  body.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <h3>${escapeHtml(dt("leveling.enabled"))}</h3>
        <span class="badge ${s.enabled ? "ok" : ""}">${escapeHtml(dt(s.enabled ? "leveling.on" : "leveling.off"))}</span>
      </div>
      ${switchRow("enabled", "leveling.enabled", "leveling.enabledDesc")}
      <div class="lv-section-title">${escapeHtml(dt("leveling.xpSection"))}</div>
      <div class="lv-grid">
        <div class="field">
          <label for="lvXpMin">${escapeHtml(dt("leveling.xpMin"))}</label>
          <input id="lvXpMin" type="number" min="1" max="500" step="1" data-lv-num="xp_min" value="${escapeHtml(String(s.xp_min))}"${ro} />
        </div>
        <div class="field">
          <label for="lvXpMax">${escapeHtml(dt("leveling.xpMax"))}</label>
          <input id="lvXpMax" type="number" min="1" max="1000" step="1" data-lv-num="xp_max" value="${escapeHtml(String(s.xp_max))}"${ro} />
        </div>
        <div class="field">
          <label for="lvCooldown">${escapeHtml(dt("leveling.cooldown"))}</label>
          <input id="lvCooldown" type="number" min="0" max="86400" step="1" data-lv-num="cooldown_seconds" value="${escapeHtml(String(s.cooldown_seconds))}"${ro} />
          <p class="hint">${escapeHtml(dt("leveling.cooldownHint"))}</p>
        </div>
      </div>
      <div class="lv-section-title">${escapeHtml(dt("leveling.antiSpam"))}</div>
      ${switchRow("anti_spam", "leveling.antiSpam", "leveling.antiSpamDesc")}
      <div class="lv-grid-2">
        <div class="field">
          <label for="lvSpamWindow">${escapeHtml(dt("leveling.spamWindow"))}</label>
          <input id="lvSpamWindow" type="number" min="3" max="120" step="1" data-lv-num="spam_window_seconds" value="${escapeHtml(String(s.spam_window_seconds))}"${ro} />
        </div>
        <div class="field">
          <label for="lvSpamMax">${escapeHtml(dt("leveling.spamMax"))}</label>
          <input id="lvSpamMax" type="number" min="2" max="50" step="1" data-lv-num="spam_max_messages" value="${escapeHtml(String(s.spam_max_messages))}"${ro} />
        </div>
      </div>
      <div class="lv-section-title">${escapeHtml(dt("leveling.levelupSection"))}</div>
      ${switchRow("levelup_enabled", "leveling.levelupEnabled", "leveling.levelupEnabledDesc")}
      <div class="lv-grid-2">
        <div class="field">
          <label for="lvLevelupChannel">${escapeHtml(dt("leveling.levelupChannel"))}</label>
          <select id="lvLevelupChannel" data-lv-select="levelup_channel_id"${ro}>${lvChannelOptions(s.levelup_channel_id)}</select>
        </div>
        <div class="field">
          <label for="lvLevelupMessage">${escapeHtml(dt("leveling.levelupMessage"))}</label>
          <input id="lvLevelupMessage" type="text" maxlength="300" data-lv-text="levelup_message" value="${escapeHtml(s.levelup_message)}"${ro} />
          <p class="hint">${escapeHtml(dt("leveling.levelupMessageHint"))}</p>
        </div>
      </div>
      <div class="lv-section-title">${escapeHtml(dt("leveling.exemptSection"))}</div>
      <div class="lv-grid-2">
        <div class="field">
          <label>${escapeHtml(dt("leveling.exemptChannels"))}</label>
          ${lvExemptChannelsHtml(s.exempt_channels)}
        </div>
        <div class="field">
          <label>${escapeHtml(dt("leveling.exemptRoles"))}</label>
          ${lvExemptRolesHtml(s.exempt_roles)}
        </div>
      </div>
      <div class="lv-section-title">${escapeHtml(dt("leveling.rewardsSection"))}</div>
      <p class="hint">${escapeHtml(dt("leveling.rewardsDesc"))}</p>
      <div class="lv-rewards" id="lvRewards">${rewardRows}</div>
      <button class="btn secondary small" type="button" data-lv-add-reward${ro}>+ ${escapeHtml(dt("leveling.addReward"))}</button>
      <div class="lv-actions">
        <button class="btn primary small" type="button" data-lv-save${ro || lv.saving ? " disabled" : ""}>${escapeHtml(dt("leveling.save"))}</button>
        <span class="lv-status ${escapeHtml(statusKind)}" id="lvStatus">${escapeHtml(statusText)}</span>
      </div>
    </div>
    <div class="panel-card">
      <div class="panel-head">
        <h3>${escapeHtml(dt("leveling.boardTitle"))}</h3>
        <button class="btn secondary small" type="button" data-lv-board-refresh>${escapeHtml(dt("leveling.boardRefresh"))}</button>
      </div>
      <p class="panel-desc">${escapeHtml(dt("leveling.boardDesc"))}</p>
      ${boardHtml}
    </div>`;
}

async function saveLeveling() {
  const lv = state.leveling;
  const s = lv.settings;
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!s || !guildId || lv.saving) return;
  if (!state.me?.authenticated) {
    notify(dt("msg.loginNeeded"), true);
    return;
  }
  const fail = (text) => {
    lv.saving = false;
    lv.message = text;
    lv.messageKind = "error";
    notify(text, true);
    renderLeveling();
  };
  const isInt = (v) => Number.isInteger(v);
  if (
    !isInt(s.xp_min) || s.xp_min < 1 || s.xp_min > 500 ||
    !isInt(s.xp_max) || s.xp_max < 1 || s.xp_max > 1000 || s.xp_max < s.xp_min ||
    !isInt(s.cooldown_seconds) || s.cooldown_seconds < 0 || s.cooldown_seconds > 86400 ||
    !isInt(s.spam_window_seconds) || s.spam_window_seconds < 3 || s.spam_window_seconds > 120 ||
    !isInt(s.spam_max_messages) || s.spam_max_messages < 2 || s.spam_max_messages > 50
  ) {
    return fail(dt("leveling.errorNumbers"));
  }
  const seenLevels = new Set();
  for (const r of s.reward_roles || []) {
    if (!isInt(r.level) || r.level < 1 || r.level > 1000) return fail(dt("leveling.errorRewardLevel"));
    if (!r.role_id) return fail(dt("leveling.errorRewardRole"));
    if (seenLevels.has(r.level)) return fail(dt("leveling.errorRewardDup"));
    seenLevels.add(r.level);
  }
  lv.saving = true;
  lv.message = "";
  lv.messageKind = "saving";
  renderLeveling();
  try {
    const saved = await apiFetch(`/api/guilds/${encodeURIComponent(guildId)}/leveling`, {
      method: "PUT",
      body: JSON.stringify({
        enabled: s.enabled,
        xp_min: s.xp_min,
        xp_max: s.xp_max,
        cooldown_seconds: s.cooldown_seconds,
        anti_spam: s.anti_spam,
        spam_window_seconds: s.spam_window_seconds,
        spam_max_messages: s.spam_max_messages,
        levelup_enabled: s.levelup_enabled,
        levelup_channel_id: s.levelup_channel_id,
        levelup_message: s.levelup_message,
        exempt_channels: s.exempt_channels,
        exempt_roles: s.exempt_roles,
        reward_roles: s.reward_roles,
      }),
    });
    if (String(state.guildId) !== guildId) return;
    applyLevelingPayload(saved, guildId);
    lv.saving = false;
    lv.message = dt("leveling.saved");
    lv.messageKind = "ok";
    pushRecent(dt("leveling.saved"));
    notify(dt("leveling.saved"));
  } catch (err) {
    if (String(state.guildId) !== guildId) return;
    lv.saving = false;
    lv.message = dt("leveling.saveError", { msg: err.message || "Save failed" });
    lv.messageKind = "error";
    notify(lv.message, true);
  }
  renderLeveling();
  renderOverview();
}

const levelingBodyEl = $("levelingBody");
if (levelingBodyEl) {
  levelingBodyEl.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-lv-retry],[data-lv-board-refresh],[data-lv-add-reward],[data-lv-reward-remove],[data-lv-save]");
    if (!t) return;
    const s = state.leveling.settings;
    if (t.hasAttribute("data-lv-retry")) {
      loadLeveling();
      return;
    }
    if (t.hasAttribute("data-lv-board-refresh")) {
      loadLevelingBoard();
      return;
    }
    if (!s || !state.me?.authenticated) {
      if (t.hasAttribute("data-lv-save")) notify(dt("msg.loginNeeded"), true);
      return;
    }
    if (t.hasAttribute("data-lv-add-reward")) {
      const rewards = s.reward_roles || [];
      const nextLevel = rewards.length ? Math.max(...rewards.map((r) => Number(r.level) || 0)) + 1 : 1;
      s.reward_roles = [...rewards, { level: Math.min(1000, nextLevel), role_id: "" }];
      renderLeveling();
      return;
    }
    if (t.hasAttribute("data-lv-reward-remove")) {
      const index = Number(t.getAttribute("data-lv-reward-remove"));
      s.reward_roles = (s.reward_roles || []).filter((_, i) => i !== index);
      renderLeveling();
      return;
    }
    if (t.hasAttribute("data-lv-save")) saveLeveling();
  });

  const onFieldChange = (e) => {
    const t = e.target;
    const s = state.leveling.settings;
    if (!t?.dataset || !s) return;
    if (t.dataset.lvToggle) {
      if (!state.me?.authenticated) {
        t.checked = !t.checked;
        notify(dt("msg.loginNeeded"), true);
        return;
      }
      s[t.dataset.lvToggle] = Boolean(t.checked);
      return;
    }
    if (t.dataset.lvNum) {
      const n = Number.parseInt(t.value, 10);
      s[t.dataset.lvNum] = Number.isFinite(n) ? n : 0;
      return;
    }
    if (t.dataset.lvText) {
      s[t.dataset.lvText] = String(t.value || "");
      return;
    }
    if (t.dataset.lvSelect) {
      s[t.dataset.lvSelect] = String(t.value || "");
      return;
    }
    if (t.dataset.lvExempt) {
      if (!state.me?.authenticated) {
        t.checked = !t.checked;
        notify(dt("msg.loginNeeded"), true);
        return;
      }
      const key = t.dataset.lvExempt === "roles" ? "exempt_roles" : "exempt_channels";
      const id = String(t.value || "");
      const list = new Set((s[key] || []).map(String));
      if (t.checked) list.add(id);
      else list.delete(id);
      s[key] = [...list];
      return;
    }
    if (t.dataset.lvRewardLevel !== undefined && t.dataset.lvRewardLevel !== "") {
      const index = Number(t.dataset.lvRewardLevel);
      const n = Number.parseInt(t.value, 10);
      if (s.reward_roles?.[index]) s.reward_roles[index].level = Number.isFinite(n) ? n : 0;
      return;
    }
    if (t.dataset.lvRewardRole !== undefined && t.dataset.lvRewardRole !== "") {
      const index = Number(t.dataset.lvRewardRole);
      if (s.reward_roles?.[index]) s.reward_roles[index].role_id = String(t.value || "");
    }
  };
  levelingBodyEl.addEventListener("change", onFieldChange);
  levelingBodyEl.addEventListener("input", (e) => {
    // Text and number editing must not re-render the form and lose focus.
    if (e.target?.dataset?.lvText || e.target?.dataset?.lvNum || e.target?.dataset?.lvRewardLevel !== undefined) {
      onFieldChange(e);
    }
  });
}

/* ---------- Welcome ---------- */

const WELCOME_TEXT_TYPES = [0, 5];
const WELCOME_PREVIEW_SAMPLE = { displayName: "New Member", username: "newmember", id: "123456789012345678" };
let welcomePreviewTimer = null;

function emptyWelcomeState() {
  return {
    status: "idle",
    error: "",
    saving: false,
    message: "",
    messageKind: "",
    guildId: "",
    settings: null,
    preview: { status: "idle", url: "", error: "", key: "" },
    uploading: false,
    bgMessage: "",
    bgMessageKind: "",
  };
}

function resetWelcomeState() {
  const p = state.welcome?.preview;
  if (p?.url) {
    try {
      URL.revokeObjectURL(p.url);
    } catch {
      // ignore
    }
  }
  state.welcome = emptyWelcomeState();
}

function applyWelcomePayload(data, guildId = "") {
  const src = data && typeof data === "object" ? data : {};
  const color = String(src.image_color || "");
  state.welcome.guildId = String(guildId || state.guildId || "");
  state.welcome.settings = {
    enabled: Boolean(src.enabled),
    channel_id: String(src.channel_id || ""),
    message_enabled: src.message_enabled === undefined ? true : Boolean(src.message_enabled),
    message: String(src.message || ""),
    mention_member: Boolean(src.mention_member),
    image_enabled: src.image_enabled === undefined ? true : Boolean(src.image_enabled),
    image_show_username: src.image_show_username === undefined ? true : Boolean(src.image_show_username),
    image_title: String(src.image_title || "Welcome"),
    image_color: /^#[0-9a-fA-F]{6}$/.test(color) ? color.toLowerCase() : "#5865f2",
    image_background: src.image_background === "custom" ? "custom" : "default",
    has_background: Boolean(src.has_background),
    background_version: String(src.background_version || ""),
  };
  state.welcome.status = "ready";
  state.welcome.error = "";
}

function invalidateWelcomePreview() {
  const p = state.welcome.preview;
  if (!p) return;
  if (p.url) {
    try {
      URL.revokeObjectURL(p.url);
    } catch {
      // ignore
    }
  }
  p.url = "";
  p.error = "";
  p.key = "";
  p.status = state.welcome.settings ? "idle" : "idle";
}

async function loadWelcome() {
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!guildId) {
    resetWelcomeState();
    renderWelcome();
    return;
  }
  if (state.welcome.status !== "ready" || state.welcome.guildId !== guildId) {
    resetWelcomeState();
    state.welcome.status = "loading";
    renderWelcome();
  }
  try {
    const data = await apiFetch(`/api/guilds/${encodeURIComponent(guildId)}/welcome`);
    if (String(state.guildId) !== guildId) return;
    invalidateWelcomePreview();
    applyWelcomePayload(data, guildId);
  } catch (err) {
    if (String(state.guildId) !== guildId) return;
    state.welcome.status = "error";
    state.welcome.error = err.message || "Load failed";
    state.welcome.settings = null;
  }
  renderWelcome();
  renderOverview();
  scheduleWelcomePreview();
}

function welcomeTextChannels() {
  return (state.channels || []).filter((c) => WELCOME_TEXT_TYPES.includes(Number(c.type)));
}

function welcomeChannelOptions(selected) {
  const id = String(selected || "");
  const channels = welcomeTextChannels();
  let html = `<option value="">${escapeHtml(dt("welcome.chooseChannel"))}</option>`;
  html += channels
    .map((c) => `<option value="${escapeHtml(String(c.id))}"${String(c.id) === id ? " selected" : ""}>${escapeHtml(lvChannelLabel(c))}</option>`)
    .join("");
  if (id && !channels.some((c) => String(c.id) === id)) {
    html += `<option value="${escapeHtml(id)}" selected>${escapeHtml(dt("welcome.missingChannel", { id }))}</option>`;
  }
  return html;
}

function welcomeChannelStatusHtml() {
  if (state.channelStatus === "loading") {
    return `<p class="hint">${escapeHtml(dt("welcome.loading"))}</p>`;
  }
  if (state.channelStatus === "error") {
    return `<p class="hint">${escapeHtml(state.channelsError || "Server fetch failed.")}</p>`;
  }
  if (!welcomeTextChannels().length) {
    return `<p class="hint">${escapeHtml(dt("welcome.noChannels"))}</p>`;
  }
  return "";
}

function welcomeSample() {
  const guild = (state.guilds || []).find((g) => String(g.id) === String(state.guildId)) || {};
  const count =
    state.membersGuildId === String(state.guildId) && Number.isFinite(state.members)
      ? state.members
      : Number(guild.memberCount) || 0;
  return {
    username: WELCOME_PREVIEW_SAMPLE.displayName,
    handle: WELCOME_PREVIEW_SAMPLE.username,
    id: WELCOME_PREVIEW_SAMPLE.id,
    server: guild.name || "Your Server",
    count,
  };
}

function welcomePreviewText(s) {
  const sample = welcomeSample();
  const mentionOn = Boolean(s.message_enabled && s.mention_member);
  const map = {
    "{user}": sample.username,
    "{username}": sample.handle,
    "{mention}": `@${mentionOn ? sample.username : sample.handle}`,
    "{server}": sample.server,
    "{count}": String(sample.count),
    "{id}": sample.id,
  };
  let text = String(s.message || "");
  for (const [key, value] of Object.entries(map)) text = text.replaceAll(key, value);
  return text;
}

function scheduleWelcomePreview({ immediate = false } = {}) {
  clearTimeout(welcomePreviewTimer);
  const s = state.welcome.settings;
  if (!s || state.welcome.status !== "ready" || !state.guildId) return;
  if (state.tab !== "welcome") return;
  if (!s.image_enabled) {
    invalidateWelcomePreview();
    state.welcome.preview.status = "off";
    renderWelcomePreview();
    return;
  }
  welcomePreviewTimer = setTimeout(refreshWelcomePreview, immediate ? 0 : 350);
}

async function refreshWelcomePreview() {
  const s = state.welcome.settings;
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!s || !guildId || state.welcome.status !== "ready") return;
  if (!s.image_enabled) {
    state.welcome.preview.status = "off";
    renderWelcomePreview();
    return;
  }
  const sample = welcomeSample();
  const key = JSON.stringify({
    g: guildId,
    title: s.image_title,
    color: s.image_color,
    show: s.image_show_username,
    server: sample.server,
    count: sample.count,
    bg: s.image_background,
    bgv: s.background_version || "",
  });
  const p = state.welcome.preview;
  if (p.status === "ready" && p.key === key && p.url) return;
  p.status = "loading";
  p.error = "";
  p.key = key;
  renderWelcomePreview();
  try {
    const res = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/welcome/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        settings: {
          image_title: s.image_title,
          image_color: s.image_color,
          image_show_username: s.image_show_username,
          image_background: s.image_background,
        },
        sample: { username: sample.username, server_name: sample.server, member_count: sample.count },
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.detail || `Request failed (${res.status})`);
    }
    const blob = await res.blob();
    if (String(state.guildId) !== guildId || p.key !== key) return;
    if (p.url) {
      try {
        URL.revokeObjectURL(p.url);
      } catch {
        // ignore
      }
    }
    p.url = URL.createObjectURL(blob);
    p.status = "ready";
  } catch (err) {
    if (p.key !== key) return;
    p.status = "error";
    p.error = err.message || "Preview failed";
  }
  renderWelcomePreview();
}

function renderWelcomePreview() {
  const s = state.welcome.settings;
  if (!s) return;
  const textEl = $("wlPreviewText");
  if (textEl) {
    textEl.textContent = s.message_enabled ? welcomePreviewText(s) : dt("welcome.previewTextOff");
  }
  const box = $("wlPreviewImgBox");
  if (!box) return;
  const p = state.welcome.preview;
  if (!s.image_enabled) {
    box.innerHTML = `<div class="empty-state small">${escapeHtml(dt("welcome.previewImageOff"))}</div>`;
  } else if (p.status === "loading" || p.status === "idle") {
    box.innerHTML = `<div class="empty-state small">${escapeHtml(dt("welcome.previewLoading"))}</div>`;
  } else if (p.status === "error") {
    box.innerHTML = `<div class="empty-state small">${escapeHtml(dt("welcome.previewError", { msg: p.error || "?" }))}</div>`;
  } else if (p.status === "ready" && p.url) {
    box.innerHTML = `<img src="${escapeHtml(p.url)}" alt="${escapeHtml(dt("welcome.previewImageLabel"))}" />`;
  } else {
    box.innerHTML = `<div class="empty-state small">${escapeHtml(dt("welcome.previewLoading"))}</div>`;
  }
}

function welcomeModeKey(s) {
  if (s.message_enabled && s.image_enabled) return "welcome.modeBoth";
  if (s.message_enabled) return "welcome.modeText";
  return "welcome.modeImage";
}

function renderWelcome() {
  const body = $("welcomeBody");
  if (!body) return;
  const wl = state.welcome;
  const setText = (id, text) => {
    const el = $(id);
    if (el) el.textContent = text;
  };
  const ready = wl.status === "ready" && wl.settings;
  setText("welcomeBadge", ready ? dt(wl.settings.enabled ? "welcome.on" : "welcome.off") : "—");
  setText("welcomeContentBadge", ready ? dt(welcomeModeKey(wl.settings)) : "—");
  const roBadge = $("welcomeReadOnly");
  if (roBadge) roBadge.textContent = state.me?.authenticated ? "" : dt("welcome.readOnly");
  setText("countWelcome", ready && wl.settings.enabled ? "1" : "0");

  if (!state.guildId) {
    body.innerHTML = `<div class="empty-state small">${escapeHtml(dt("welcome.needServer"))}</div>`;
    return;
  }
  if (wl.status === "loading" && !wl.settings) {
    body.innerHTML = `<div class="empty-state small">${escapeHtml(dt("welcome.loading"))}</div>`;
    return;
  }
  if (wl.status === "error" && !wl.settings) {
    body.innerHTML = `<div class="panel-card"><div class="empty-state small">${escapeHtml(dt("welcome.loadError", { msg: wl.error || "?" }))}</div><div class="settings-actions"><button class="btn secondary small" type="button" data-wl-retry>${escapeHtml(dt("welcome.retry"))}</button></div></div>`;
    return;
  }
  if (!ready) {
    body.innerHTML = `<div class="empty-state small">${escapeHtml(dt("welcome.loading"))}</div>`;
    return;
  }

  const s = wl.settings;
  const ro = state.me?.authenticated ? "" : " disabled";
  const switchRow = (field, titleKey, descKey) => `
    <div class="lv-option-row">
      <div><b>${escapeHtml(dt(titleKey))}</b><small>${escapeHtml(dt(descKey))}</small></div>
      <label class="switch"><input type="checkbox" data-wl-toggle="${field}"${s[field] ? " checked" : ""}${ro} /><span class="slider"></span></label>
    </div>`;

  const statusText = wl.saving ? dt("welcome.saving") : wl.message || "";
  const statusKind = wl.saving ? "saving" : wl.messageKind || "";
  const channelHint = welcomeChannelStatusHtml();
  const bgStatus = wl.uploading ? dt("welcome.bgUploading") : wl.bgMessage || "";
  const bgStatusKind = wl.uploading ? "saving" : wl.bgMessageKind || "";
  const bgThumb = s.has_background
    ? `<div class="wl-bg-thumb"><img src="/api/guilds/${encodeURIComponent(String(wl.guildId || state.guildId))}/welcome/background?v=${encodeURIComponent(s.background_version || "0")}" alt="${escapeHtml(dt("welcome.bgPreviewLabel"))}" /></div>`
    : `<p class="hint">${escapeHtml(dt("welcome.bgNone"))}</p>`;

  body.innerHTML = `
    <div class="panel-card">
      <div class="panel-head">
        <h3>${escapeHtml(dt("welcome.statusSection"))}</h3>
        <span class="badge ${s.enabled ? "ok" : ""}">${escapeHtml(dt(s.enabled ? "welcome.on" : "welcome.off"))}</span>
      </div>
      ${switchRow("enabled", "welcome.enabled", "welcome.enabledDesc")}
      <div class="field">
        <label for="wlChannel">${escapeHtml(dt("welcome.channel"))}</label>
        <select id="wlChannel" data-wl-select="channel_id"${ro}>${welcomeChannelOptions(s.channel_id)}</select>
        ${channelHint}
      </div>
    </div>

    <div class="panel-card">
      <div class="panel-head">
        <h3>${escapeHtml(dt("welcome.textSection"))}</h3>
        <span class="badge ${s.message_enabled ? "ok" : ""}">${escapeHtml(dt(s.message_enabled ? "welcome.on" : "welcome.off"))}</span>
      </div>
      ${switchRow("message_enabled", "welcome.messageEnabled", "welcome.messageEnabledDesc")}
      ${
        s.message_enabled
          ? `<div class="field">
        <label for="wlMessage">${escapeHtml(dt("welcome.messageLabel"))}</label>
        <textarea id="wlMessage" class="wl-textarea" rows="3" maxlength="1000" data-wl-text="message"${ro}>${escapeHtml(s.message)}</textarea>
        <p class="hint">${escapeHtml(dt("welcome.messageHint"))}</p>
        <div class="wl-vars">${["{user}", "{username}", "{mention}", "{server}", "{count}", "{id}"]
          .map((v) => `<span class="wl-var">${escapeHtml(v)}</span>`)
          .join("")}</div>
      </div>
      ${switchRow("mention_member", "welcome.mention", "welcome.mentionDesc")}`
          : `<p class="hint">${escapeHtml(dt("welcome.mentionOffNote"))}</p>`
      }
    </div>

    <div class="panel-card">
      <div class="panel-head">
        <h3>${escapeHtml(dt("welcome.imageSection"))}</h3>
        <span class="badge ${s.image_enabled ? "ok" : ""}">${escapeHtml(dt(s.image_enabled ? "welcome.on" : "welcome.off"))}</span>
      </div>
      ${switchRow("image_enabled", "welcome.imageEnabled", "welcome.imageEnabledDesc")}
      ${
        s.image_enabled
          ? `${switchRow("image_show_username", "welcome.showUsername", "welcome.showUsernameDesc")}
      <div class="lv-grid-2">
        <div class="field">
          <label for="wlImageTitle">${escapeHtml(dt("welcome.imageTitle"))}</label>
          <input id="wlImageTitle" type="text" maxlength="40" data-wl-text="image_title" value="${escapeHtml(s.image_title)}"${ro} />
          <p class="hint">${escapeHtml(dt("welcome.imageTitleHint"))}</p>
        </div>
        <div class="field">
          <label for="wlImageColor">${escapeHtml(dt("welcome.imageColor"))}</label>
          <input id="wlImageColor" type="color" class="wl-color" data-wl-color="image_color" value="${escapeHtml(s.image_color)}"${ro} />
        </div>
      </div>
      <p class="hint">${escapeHtml(dt("welcome.imageFallback"))}</p>
      <div class="lv-section-title">${escapeHtml(dt("welcome.bgSection"))}</div>
      <p class="hint">${escapeHtml(dt("welcome.bgHint"))}</p>
      <div class="wl-bg-modes">
        <button type="button" class="btn small ${s.image_background === "default" ? "primary" : "secondary"}" data-wl-bg-mode="default"${ro}>${escapeHtml(dt("welcome.bgDefault"))}</button>
        <button type="button" class="btn small ${s.image_background === "custom" ? "primary" : "secondary"}" data-wl-bg-mode="custom"${s.has_background ? "" : " disabled"}${ro}>${escapeHtml(dt("welcome.bgCustom"))}</button>
        <button type="button" class="btn ghost small" data-wl-bg-restore${ro || s.image_background === "default" ? " disabled" : ""}>${escapeHtml(dt("welcome.bgRestore"))}</button>
      </div>
      <div class="wl-bg-upload">
        <label class="wl-bg-upload-btn btn secondary small" for="wlBgFile">${escapeHtml(dt(s.has_background ? "welcome.bgReplace" : "welcome.bgUpload"))}</label>
        <input id="wlBgFile" class="wl-bg-file" type="file" accept="image/png,image/jpeg,image/webp" data-wl-bg-file${ro} />
        <span class="lv-status ${escapeHtml(bgStatusKind)}" id="wlBgStatus">${escapeHtml(bgStatus)}</span>
      </div>
      ${bgThumb}`
          : ""
      }
    </div>

    <div class="panel-card">
      <div class="panel-head">
        <h3>${escapeHtml(dt("welcome.previewTitle"))}</h3>
        <button class="btn secondary small" type="button" data-wl-preview-refresh>${escapeHtml(dt("welcome.previewRefresh"))}</button>
      </div>
      <p class="panel-desc">${escapeHtml(dt("welcome.previewDesc"))}</p>
      <div class="lv-section-title">${escapeHtml(dt("welcome.previewTextLabel"))}</div>
      <div class="wl-preview-text" id="wlPreviewText"></div>
      <div class="lv-section-title">${escapeHtml(dt("welcome.previewImageLabel"))}</div>
      <div class="wl-preview-img" id="wlPreviewImgBox"></div>
      <div class="lv-actions">
        <button class="btn primary small" type="button" data-wl-save${ro || wl.saving ? " disabled" : ""}>${escapeHtml(dt("welcome.save"))}</button>
        <span class="lv-status ${escapeHtml(statusKind)}" id="wlStatus">${escapeHtml(statusText)}</span>
      </div>
    </div>`;

  renderWelcomePreview();
}

async function saveWelcome() {
  const wl = state.welcome;
  const s = wl.settings;
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!s || !guildId || wl.saving) return;
  if (!state.me?.authenticated) {
    notify(dt("msg.loginNeeded"), true);
    return;
  }
  const fail = (text) => {
    wl.saving = false;
    wl.message = text;
    wl.messageKind = "error";
    notify(text, true);
    renderWelcome();
  };
  if (!s.message_enabled && !s.image_enabled) return fail(dt("welcome.previewEmpty"));
  if (s.enabled && !s.channel_id) return fail(dt("welcome.chooseChannel"));
  wl.saving = true;
  wl.message = "";
  wl.messageKind = "saving";
  renderWelcome();
  try {
    const saved = await apiFetch(`/api/guilds/${encodeURIComponent(guildId)}/welcome`, {
      method: "PUT",
      body: JSON.stringify({
        enabled: s.enabled,
        channel_id: s.channel_id,
        message_enabled: s.message_enabled,
        message: s.message,
        mention_member: s.mention_member,
        image_enabled: s.image_enabled,
        image_show_username: s.image_show_username,
        image_title: s.image_title,
        image_color: s.image_color,
        image_background: s.image_background,
      }),
    });
    if (String(state.guildId) !== guildId) return;
    invalidateWelcomePreview();
    applyWelcomePayload(saved, guildId);
    wl.saving = false;
    wl.message = dt("welcome.saved");
    wl.messageKind = "ok";
    pushRecent(dt("welcome.saved"));
    notify(dt("welcome.saved"));
  } catch (err) {
    if (String(state.guildId) !== guildId) return;
    wl.saving = false;
    wl.message = dt("welcome.saveError", { msg: err.message || "Save failed" });
    wl.messageKind = "error";
    notify(wl.message, true);
  }
  renderWelcome();
  renderOverview();
  scheduleWelcomePreview({ immediate: true });
}

const WELCOME_BG_TYPES = ["image/png", "image/jpeg", "image/webp"];
const WELCOME_BG_MAX_BYTES = 5 * 1024 * 1024;

function setWelcomeBgMessage(text, kind) {
  const wl = state.welcome;
  wl.bgMessage = text || "";
  wl.bgMessageKind = kind || "";
  const el = $("wlBgStatus");
  if (el) {
    el.textContent = wl.bgMessage;
    el.className = `lv-status ${wl.bgMessageKind}`;
  }
}

// Uploads one custom background image. Type and size are checked here and
// again on the server. The server keeps the default background too.
async function handleWelcomeBackgroundFile(input) {
  const file = input?.files?.[0];
  if (input) input.value = "";
  if (!file) return;
  const wl = state.welcome;
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!guildId || !wl.settings || wl.uploading) return;
  if (!state.me?.authenticated) {
    notify(dt("msg.loginNeeded"), true);
    renderWelcome();
    return;
  }
  const type = String(file.type || "").toLowerCase();
  if (!WELCOME_BG_TYPES.includes(type)) {
    setWelcomeBgMessage(dt("welcome.bgTypeError"), "error");
    notify(dt("welcome.bgTypeError"), true);
    return;
  }
  if (file.size > WELCOME_BG_MAX_BYTES) {
    setWelcomeBgMessage(dt("welcome.bgSizeError"), "error");
    notify(dt("welcome.bgSizeError"), true);
    return;
  }
  wl.uploading = true;
  wl.bgMessage = "";
  wl.bgMessageKind = "saving";
  renderWelcome();
  try {
    const buffer = await file.arrayBuffer();
    const res = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/welcome/background`, {
      method: "POST",
      headers: { "Content-Type": type },
      body: buffer,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || `Upload failed (${res.status})`);
    if (String(state.guildId) !== guildId) return;
    wl.uploading = false;
    applyWelcomePayload(data, guildId);
    invalidateWelcomePreview();
    wl.message = "";
    wl.messageKind = "";
    wl.bgMessage = dt("welcome.bgUploaded");
    wl.bgMessageKind = "ok";
    notify(dt("welcome.bgUploaded"));
    renderWelcome();
    renderOverview();
    scheduleWelcomePreview({ immediate: true });
  } catch (err) {
    if (String(state.guildId) !== guildId) return;
    wl.uploading = false;
    const msg = dt("welcome.bgUploadError", { msg: err.message || "Upload failed" });
    wl.bgMessage = msg;
    wl.bgMessageKind = "error";
    notify(msg, true);
    renderWelcome();
  }
}

const welcomeBodyEl = $("welcomeBody");
if (welcomeBodyEl) {
  welcomeBodyEl.addEventListener("click", (e) => {
    const target = e.target.closest?.("[data-wl-retry],[data-wl-preview-refresh],[data-wl-save],[data-wl-bg-mode],[data-wl-bg-restore]");
    if (!target) return;
    if (target.hasAttribute("data-wl-retry")) {
      loadWelcome();
      return;
    }
    if (target.hasAttribute("data-wl-preview-refresh")) {
      invalidateWelcomePreview();
      state.welcome.preview.status = state.welcome.settings?.image_enabled ? "idle" : "off";
      renderWelcomePreview();
      scheduleWelcomePreview({ immediate: true });
      return;
    }
    if (target.hasAttribute("data-wl-bg-mode") || target.hasAttribute("data-wl-bg-restore")) {
      if (target.disabled) return;
      if (!state.me?.authenticated) {
        notify(dt("msg.loginNeeded"), true);
        return;
      }
      const s = state.welcome.settings;
      if (!s) return;
      const mode = target.hasAttribute("data-wl-bg-restore") ? "default" : target.getAttribute("data-wl-bg-mode");
      if (mode === "custom" && !s.has_background) {
        notify(dt("welcome.bgNone"), true);
        return;
      }
      s.image_background = mode === "custom" ? "custom" : "default";
      state.welcome.message = "";
      state.welcome.messageKind = "";
      invalidateWelcomePreview();
      renderWelcome();
      scheduleWelcomePreview({ immediate: true });
      return;
    }
    if (target.hasAttribute("data-wl-save")) {
      if (!state.me?.authenticated) {
        notify(dt("msg.loginNeeded"), true);
        return;
      }
      saveWelcome();
    }
  });

  const applyField = (t) => {
    const s = state.welcome.settings;
    if (!t?.dataset || !s) return false;
    if (t.dataset.wlToggle) {
      if (!state.me?.authenticated) {
        t.checked = !t.checked;
        notify(dt("msg.loginNeeded"), true);
        return false;
      }
      s[t.dataset.wlToggle] = Boolean(t.checked);
      return true;
    }
    if (t.dataset.wlSelect) {
      if (!state.me?.authenticated) {
        notify(dt("msg.loginNeeded"), true);
        renderWelcome();
        return false;
      }
      s[t.dataset.wlSelect] = String(t.value || "");
      return true;
    }
    if (t.dataset.wlText) {
      s[t.dataset.wlText] = String(t.value || "");
      return false;
    }
    if (t.dataset.wlColor) {
      s[t.dataset.wlColor] = String(t.value || "#5865f2");
      return false;
    }
    return false;
  };

  welcomeBodyEl.addEventListener("change", (e) => {
    const t = e.target;
    if (t?.matches?.("[data-wl-bg-file]")) {
      handleWelcomeBackgroundFile(t);
      return;
    }
    const rerender = applyField(t);
    if (rerender) renderWelcome();
    else renderWelcomePreview();
    scheduleWelcomePreview();
  });
  welcomeBodyEl.addEventListener("input", (e) => {
    const t = e.target;
    const rerender = applyField(t);
    if (rerender) renderWelcome();
    else renderWelcomePreview();
    scheduleWelcomePreview();
  });
}

/* ---------- Staff Applications ---------- */

function emptyApplicationsState() {
  return {
    status: "idle",
    error: "",
    guildId: "",
    data: null,
    saving: false,
    message: "",
    messageKind: "",
    newQuestion: { label: "", help: "", required: true },
  };
}

function resetApplicationsState() {
  state.applications = emptyApplicationsState();
}

function applicationsFromServer(data) {
  const src = data && typeof data === "object" ? data : {};
  const s = src.settings || {};
  return {
    settings: {
      panel_channel_id: String(s.panel_channel_id || ""),
      panel_message_id: String(s.panel_message_id || ""),
      panel_title: String(s.panel_title || ""),
      panel_description: String(s.panel_description || ""),
      button_label: String(s.button_label || ""),
      panel_color: String(s.panel_color || "#5865f2"),
      review_channel_id: String(s.review_channel_id || ""),
      reviewer_roles: Array.isArray(s.reviewer_roles) ? s.reviewer_roles.map(String) : [],
      accept_roles: Array.isArray(s.accept_roles) ? s.accept_roles.map(String) : [],
      reject_roles: Array.isArray(s.reject_roles) ? s.reject_roles.map(String) : [],
      accept_message: String(s.accept_message || ""),
      reject_message: String(s.reject_message || ""),
    },
    questions: (Array.isArray(src.questions) ? src.questions : []).map((q) => ({
      id: String(q.id || ""),
      label: String(q.label || ""),
      help: String(q.help || ""),
      required: Boolean(q.required),
    })),
    applications: (Array.isArray(src.applications) ? src.applications : []).map((a) => ({
      id: String(a.id || ""),
      user_id: String(a.user_id || ""),
      username: String(a.username || ""),
      status: ["pending", "accepted", "rejected"].includes(a.status) ? a.status : "pending",
      answers: (Array.isArray(a.answers) ? a.answers : []).map((x) => ({
        label: String(x.label || ""),
        answer: String(x.answer || ""),
      })),
      reviewer_id: String(a.reviewer_id || ""),
      reviewer_tag: String(a.reviewer_tag || ""),
      decided_at: String(a.decided_at || ""),
      created_at: String(a.created_at || ""),
      roles_applied: Array.isArray(a.roles_applied) ? a.roles_applied.map(String) : [],
      role_error: String(a.role_error || ""),
      dm_status: ["sent", "failed"].includes(a.dm_status) ? a.dm_status : "none",
      dm_error: String(a.dm_error || ""),
    })),
    panelSummary: src.panelSummary || { posted: false },
    variables: Array.isArray(src.variables) ? src.variables : [],
  };
}

function applicationPendingCount() {
  const list = state.applications?.data?.applications || [];
  return list.filter((a) => a.status === "pending").length;
}

function applyApplicationsPayload(data, { keepSettings = false } = {}) {
  const prevSettings = state.applications.data?.settings || null;
  const guildId = state.guildId ? String(state.guildId) : "";
  state.applications.data = applicationsFromServer(data);
  if (keepSettings && prevSettings) state.applications.data.settings = prevSettings;
  state.applications.guildId = guildId;
  state.applications.status = "ready";
  state.applications.error = "";
}

async function loadApplications() {
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!guildId) {
    resetApplicationsState();
    renderApplications();
    return;
  }
  if (state.applications.status !== "ready" || state.applications.guildId !== guildId) {
    resetApplicationsState();
    state.applications.status = "loading";
    renderApplications();
  }
  try {
    const data = await apiFetch(`/api/guilds/${encodeURIComponent(guildId)}/applications`);
    if (String(state.guildId) !== guildId) return;
    applyApplicationsPayload(data);
  } catch (err) {
    if (String(state.guildId) !== guildId) return;
    state.applications.status = "error";
    state.applications.error = err.message || "Load failed";
    state.applications.data = null;
  }
  renderApplications();
  renderOverview();
}

function applicationGuard() {
  if (!state.me?.authenticated) {
    notify(dt("applications.loginNeeded"), true);
    return false;
  }
  if (!state.guildId) {
    notify(dt("applications.pickServer"), true);
    return false;
  }
  return true;
}

function applicationTextChannels() {
  return (state.channels || []).filter((c) => [0, 5].includes(Number(c.type)));
}

function apChannelOptions(selected, emptyKey) {
  const id = String(selected || "");
  const channels = applicationTextChannels();
  let html = `<option value="">${escapeHtml(dt(emptyKey))}</option>`;
  html += channels
    .map((c) => `<option value="${escapeHtml(String(c.id))}"${String(c.id) === id ? " selected" : ""}>${escapeHtml(lvChannelLabel(c))}</option>`)
    .join("");
  if (id && !channels.some((c) => String(c.id) === id)) {
    html += `<option value="${escapeHtml(id)}" selected>${escapeHtml(dt("welcome.missingChannel", { id }))}</option>`;
  }
  return html;
}

function apRoleChecks(field, settings, readOnly) {
  const ids = (settings[field] || []).map(String);
  const roles = state.roles || [];
  const known = new Set(roles.map((r) => String(r.id)));
  const rows = roles.map((r) => {
    const rid = String(r.id);
    return `<label class="lv-check"><input type="checkbox" data-ap-role="${field}" data-role="${escapeHtml(rid)}"${ids.includes(rid) ? " checked" : ""}${readOnly} /><span class="lv-role-dot" style="background:${hexColor(r.color)}"></span><span>@${escapeHtml(r.name)}</span></label>`;
  });
  for (const id of ids) {
    if (known.has(id)) continue;
    rows.push(`<label class="lv-check ap-role-missing"><input type="checkbox" data-ap-role="${field}" data-role="${escapeHtml(id)}" checked${readOnly} /><span>⚠ ${escapeHtml(dt("applications.review.roleMissing", { id }))}</span></label>`);
  }
  if (!rows.length) return `<p class="hint">${escapeHtml(dt("applications.review.rolesEmpty"))}</p>`;
  return `<div class="lv-checks">${rows.join("")}</div>`;
}

function applicationStatusBadge(status) {
  const label = status === "accepted" ? dt("applications.list.accepted") : status === "rejected" ? dt("applications.list.rejected") : dt("applications.list.pending");
  const cls = status === "accepted" ? "ok" : status === "rejected" ? "danger" : "admin";
  return `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
}

function applicationCardHtml(app) {
  const date = app.created_at ? new Date(app.created_at).toLocaleString(state.dashLang || "en") : "—";
  const reviewer = app.reviewer_id
    ? `${app.reviewer_tag || app.reviewer_id} (${app.reviewer_id})`
    : dt("applications.list.unreviewed");
  const dm = app.dm_status === "failed"
    ? `<span class="ap-warn">⚠ ${escapeHtml(dt("applications.list.dmFailed"))}: ${escapeHtml(app.dm_error || "—")}</span>`
    : app.dm_status === "sent"
      ? `<span class="ap-ok">✉ ${escapeHtml(dt("applications.list.dmSent"))}</span>`
      : `<span class="ap-muted">${escapeHtml(dt("applications.list.dmNone"))}</span>`;
  const answers = app.answers.length
    ? app.answers
        .map((a) => `<div class="ap-answer"><b>${escapeHtml(a.label)}</b><p>${escapeHtml(a.answer)}</p></div>`)
        .join("")
    : `<p class="hint">${escapeHtml(dt("applications.list.noAnswers"))}</p>`;
  return `<article class="ap-app-card">
    <div class="ap-app-head">
      <div><b>${escapeHtml(app.username || app.user_id)}</b> <small class="ap-muted">(${escapeHtml(app.user_id)})</small></div>
      ${applicationStatusBadge(app.status)}
    </div>
    <div class="ap-meta">
      <span>${escapeHtml(dt("applications.list.submitted"))}: ${escapeHtml(date)}</span>
      <span>${escapeHtml(dt("applications.list.reviewer"))}: ${escapeHtml(reviewer)}</span>
      ${app.roles_applied.length ? `<span>${escapeHtml(dt("applications.list.rolesApplied", { n: app.roles_applied.length }))}</span>` : ""}
      ${dm}
    </div>
    ${app.role_error ? `<p class="ap-error">${escapeHtml(dt("applications.list.roleError"))}: ${escapeHtml(app.role_error)}</p>` : ""}
    <div class="lv-section-title">${escapeHtml(dt("applications.list.answers"))}</div>
    <div class="ap-answers">${answers}</div>
  </article>`;
}

function renderApplications() {
  const body = $("applicationsBody");
  if (!body) return;
  const ap = state.applications;
  const d = ap.data;
  const ready = ap.status === "ready" && d;
  const badge = $("applicationsBadge");
  if (badge) badge.textContent = ready ? dt("applications.badgeQuestions", { n: d.questions.length }) : "—";
  const pendingBadge = $("applicationsPendingBadge");
  if (pendingBadge) {
    pendingBadge.textContent = ready ? dt("applications.badgePending", { n: applicationPendingCount() }) : "—";
    pendingBadge.className = `badge ${ready && applicationPendingCount() ? "admin" : ""}`;
  }
  const roBadge = $("applicationsReadOnly");
  if (roBadge) roBadge.textContent = state.me?.authenticated ? "" : dt("applications.readOnly");
  const countEl = $("countApplications");
  if (countEl) countEl.textContent = ready ? String(applicationPendingCount()) : "0";

  if (!state.guildId) {
    body.innerHTML = `<div class="empty-state small">${escapeHtml(dt("applications.needServer"))}</div>`;
    return;
  }
  if (ap.status === "loading" && !d) {
    body.innerHTML = `<div class="empty-state small"><span class="tk-spinner"></span>${escapeHtml(dt("applications.loading"))}</div>`;
    return;
  }
  if (ap.status === "error" && !d) {
    body.innerHTML = `<div class="panel-card"><div class="empty-state small">${escapeHtml(dt("applications.loadError", { msg: ap.error || "?" }))}</div><div class="settings-actions"><button class="btn secondary small" type="button" data-ap-btn="retry">${escapeHtml(dt("applications.retry"))}</button></div></div>`;
    return;
  }
  if (!ready) {
    body.innerHTML = `<div class="empty-state small">${escapeHtml(dt("applications.loading"))}</div>`;
    return;
  }

  const s = d.settings;
  const ro = state.me?.authenticated ? "" : " disabled";
  const posted = Boolean(d.panelSummary?.posted);
  const statusText = ap.saving ? dt("applications.panel.publishing") : ap.message || "";
  const statusKind = ap.saving ? "saving" : ap.messageKind || "";
  const nq = ap.newQuestion;

  const panelCard = `<section class="panel-card" id="apPanel">
    <div class="panel-head">
      <h3>${escapeHtml(dt("applications.panel.title"))}</h3>
      <span class="badge ${posted ? "ok" : ""}">${escapeHtml(dt(posted ? "applications.panel.published" : "applications.panel.notPublished"))}</span>
    </div>
    <p class="panel-desc">${escapeHtml(dt("applications.panel.desc"))}</p>
    <div class="field">
      <label>${escapeHtml(dt("applications.panel.channel"))}</label>
      <select data-ap-select="panel_channel_id"${ro}>${apChannelOptions(s.panel_channel_id, "applications.panel.chooseChannel")}</select>
      <p class="hint">${escapeHtml(dt("applications.panel.channelHint"))}</p>
    </div>
    <div class="lv-grid-2">
      <div class="field">
        <label>${escapeHtml(dt("applications.panel.panelTitle"))}</label>
        <input type="text" maxlength="256" data-ap-text="panel_title" value="${escapeHtml(s.panel_title)}"${ro} />
      </div>
      <div class="field">
        <label>${escapeHtml(dt("applications.panel.buttonLabel"))}</label>
        <input type="text" maxlength="80" data-ap-text="button_label" value="${escapeHtml(s.button_label)}"${ro} />
      </div>
    </div>
    <div class="field">
      <label>${escapeHtml(dt("applications.panel.panelDescription"))}</label>
      <textarea rows="3" maxlength="2000" data-ap-text="panel_description"${ro}>${escapeHtml(s.panel_description)}</textarea>
    </div>
    <div class="lv-grid-2">
      <div class="field">
        <label>${escapeHtml(dt("applications.panel.color"))}</label>
        <input type="color" class="wl-color" data-ap-color="panel_color" value="${escapeHtml(logColorValid(s.panel_color) ? normalizeLogHex(s.panel_color) : "#5865f2")}"${ro} />
      </div>
    </div>
    <div class="lv-actions">
      <button class="btn primary small" type="button" data-ap-btn="publish"${ro || ap.saving ? " disabled" : ""}>${escapeHtml(dt(posted ? "applications.panel.republish" : "applications.panel.publish"))}</button>
      <span class="lv-status ${escapeHtml(statusKind)}">${escapeHtml(statusText)}</span>
    </div>
  </section>`;

  const reviewCard = `<section class="panel-card" id="apReview">
    <div class="panel-head">
      <h3>${escapeHtml(dt("applications.review.title"))}</h3>
    </div>
    <p class="panel-desc">${escapeHtml(dt("applications.review.desc"))}</p>
    <div class="field">
      <label>${escapeHtml(dt("applications.review.channel"))}</label>
      <select data-ap-select="review_channel_id"${ro}>${apChannelOptions(s.review_channel_id, "applications.review.chooseChannel")}</select>
      <p class="hint">${escapeHtml(dt("applications.review.channelHint"))}</p>
    </div>
    <div class="field">
      <label>${escapeHtml(dt("applications.review.reviewerRoles"))}</label>
      ${apRoleChecks("reviewer_roles", s, ro)}
      <p class="hint">${escapeHtml(dt("applications.review.reviewerRolesHint"))}</p>
    </div>
    <div class="lv-grid-2">
      <div class="field">
        <label>${escapeHtml(dt("applications.review.acceptRoles"))}</label>
        ${apRoleChecks("accept_roles", s, ro)}
        <p class="hint">${escapeHtml(dt("applications.review.acceptRolesHint"))}</p>
      </div>
      <div class="field">
        <label>${escapeHtml(dt("applications.review.rejectRoles"))}</label>
        ${apRoleChecks("reject_roles", s, ro)}
        <p class="hint">${escapeHtml(dt("applications.review.rejectRolesHint"))}</p>
      </div>
    </div>
    <div class="lv-grid-2">
      <div class="field">
        <label>${escapeHtml(dt("applications.review.acceptMessage"))}</label>
        <textarea rows="3" maxlength="1500" data-ap-text="accept_message"${ro}>${escapeHtml(s.accept_message)}</textarea>
        <p class="hint">${escapeHtml(dt("applications.review.acceptMessageHint"))}</p>
      </div>
      <div class="field">
        <label>${escapeHtml(dt("applications.review.rejectMessage"))}</label>
        <textarea rows="3" maxlength="1500" data-ap-text="reject_message"${ro}>${escapeHtml(s.reject_message)}</textarea>
        <p class="hint">${escapeHtml(dt("applications.review.rejectMessageHint"))}</p>
      </div>
    </div>
    <p class="hint">${escapeHtml(dt("applications.review.variablesHint"))}</p>
    <div class="lv-actions">
      <button class="btn primary small" type="button" data-ap-btn="save-settings"${ro || ap.saving ? " disabled" : ""}>${escapeHtml(dt("applications.review.save"))}</button>
    </div>
  </section>`;

  const questionCards = d.questions
    .map((q, i) => {
      const qid = escapeHtml(q.id);
      const dis = ro || (ap.saving ? " disabled" : "");
      return `<article class="ap-question">
        <div class="ap-q-head">
          <div class="tk-cat-main">
            <span class="ap-q-num">#${i + 1}</span>
            <b class="tk-cat-title">${escapeHtml(q.label || "—")}</b>
            <span class="badge ${q.required ? "admin" : ""}">${escapeHtml(dt(q.required ? "applications.q.required" : "applications.q.optional"))}</span>
          </div>
          <div class="tk-cat-actions">
            <button class="icon-btn tk-icon-btn" type="button" data-ap-btn="move-up" data-q="${qid}" title="${escapeHtml(dt("applications.q.moveUp"))}" ${i === 0 || ap.saving ? "disabled" : ""}>↑</button>
            <button class="icon-btn tk-icon-btn" type="button" data-ap-btn="move-down" data-q="${qid}" title="${escapeHtml(dt("applications.q.moveDown"))}" ${i === d.questions.length - 1 || ap.saving ? "disabled" : ""}>↓</button>
            <button class="btn ghost small danger-text" type="button" data-ap-btn="delete-question" data-q="${qid}"${dis}>${escapeHtml(dt("applications.q.delete"))}</button>
          </div>
        </div>
        <div class="field">
          <label>${escapeHtml(dt("applications.q.label"))}</label>
          <input type="text" maxlength="2000" data-ap-q-field="label" data-q="${qid}" value="${escapeHtml(q.label)}" placeholder="${escapeHtml(dt("applications.q.labelPh"))}"${dis} />
        </div>
        <div class="lv-grid-2">
          <div class="field">
            <label>${escapeHtml(dt("applications.q.help"))}</label>
            <input type="text" maxlength="100" data-ap-q-field="help" data-q="${qid}" value="${escapeHtml(q.help)}" placeholder="${escapeHtml(dt("applications.q.helpPh"))}"${dis} />
          </div>
          <div class="field">
            <label>${escapeHtml(dt("applications.q.required"))}</label>
            <label class="checkbox-row"><input type="checkbox" data-ap-q-field="required" data-q="${qid}"${q.required ? " checked" : ""}${dis} /><span>${escapeHtml(dt("applications.q.required"))}</span></label>
          </div>
        </div>
        <div class="lv-actions">
          <button class="btn primary small" type="button" data-ap-btn="save-question" data-q="${qid}"${dis}>${escapeHtml(dt("applications.q.save"))}</button>
        </div>
      </article>`;
    })
    .join("");

  const questionsCard = `<section class="panel-card" id="apQuestions">
    <div class="panel-head">
      <h3>${escapeHtml(dt("applications.q.title"))}</h3>
      <span class="badge brand">${escapeHtml(dt("applications.badgeQuestions", { n: d.questions.length }))}</span>
    </div>
    <p class="panel-desc">${escapeHtml(dt("applications.q.desc"))}</p>
    <p class="hint">${escapeHtml(dt("applications.q.limitNote"))}</p>
    <div class="ap-new-row">
      <div class="field">
        <label>${escapeHtml(dt("applications.q.label"))}</label>
        <input type="text" maxlength="2000" data-ap-new="label" value="${escapeHtml(nq.label)}" placeholder="${escapeHtml(dt("applications.q.labelPh"))}"${ro} />
      </div>
      <div class="field">
        <label>${escapeHtml(dt("applications.q.help"))}</label>
        <input type="text" maxlength="100" data-ap-new="help" value="${escapeHtml(nq.help)}" placeholder="${escapeHtml(dt("applications.q.helpPh"))}"${ro} />
      </div>
      <div class="field">
        <label>${escapeHtml(dt("applications.q.required"))}</label>
        <label class="checkbox-row"><input type="checkbox" data-ap-new="required"${nq.required ? " checked" : ""}${ro} /><span>${escapeHtml(dt("applications.q.required"))}</span></label>
      </div>
      <button class="btn secondary small" type="button" data-ap-btn="add-question"${ro || ap.saving ? " disabled" : ""}>${escapeHtml(dt("applications.q.add"))}</button>
    </div>
    <div class="ap-questions">
      ${questionCards || `<div class="empty-state"><p>${escapeHtml(dt("applications.q.empty"))}</p></div>`}
    </div>
  </section>`;

  const listCard = `<section class="panel-card" id="apList">
    <div class="panel-head">
      <h3>${escapeHtml(dt("applications.list.title"))}</h3>
      <span class="badge ${applicationPendingCount() ? "admin" : ""}">${escapeHtml(dt("applications.badgePending", { n: applicationPendingCount() }))}</span>
    </div>
    <p class="panel-desc">${escapeHtml(dt("applications.list.desc"))}</p>
    <div class="ap-apps">
      ${d.applications.length
        ? d.applications.slice().reverse().map(applicationCardHtml).join("")
        : `<div class="empty-state small">${escapeHtml(dt("applications.list.empty"))}</div>`}
    </div>
  </section>`;

  body.innerHTML = `<div class="leveling-stack">${panelCard}${reviewCard}${questionsCard}${listCard}</div>`;
}

async function applicationRequest(path, options = {}) {
  if (!applicationGuard()) return null;
  try {
    return await apiFetch(`/api/guilds/${encodeURIComponent(String(state.guildId))}/applications${path}`, options);
  } catch (err) {
    notify(err.message, true);
    renderApplications();
    return null;
  }
}

function applicationSettingsBody(s) {
  return {
    panel_title: s.panel_title,
    panel_description: s.panel_description,
    button_label: s.button_label,
    panel_color: normalizeLogHex(s.panel_color),
    review_channel_id: s.review_channel_id,
    reviewer_roles: s.reviewer_roles.map(String),
    accept_roles: s.accept_roles.map(String),
    reject_roles: s.reject_roles.map(String),
    accept_message: s.accept_message,
    reject_message: s.reject_message,
  };
}

async function saveApplicationSettings() {
  const ap = state.applications;
  const d = ap.data;
  if (!d || ap.saving || !applicationGuard()) return;
  if (!logColorValid(d.settings.panel_color)) {
    notify(dt("logs.badColor"), true);
    return;
  }
  ap.saving = true;
  ap.message = "";
  ap.messageKind = "saving";
  renderApplications();
  const data = await applicationRequest("/settings", {
    method: "PUT",
    body: JSON.stringify(applicationSettingsBody(d.settings)),
  });
  if (!data) return;
  ap.saving = false;
  applyApplicationsPayload(data);
  ap.message = dt("applications.review.saved");
  ap.messageKind = "ok";
  pushRecent(dt("applications.review.saved"));
  notify(dt("applications.review.saved"));
  renderApplications();
  renderOverview();
}

async function publishApplicationPanel() {
  const ap = state.applications;
  const d = ap.data;
  if (!d || ap.saving || !applicationGuard()) return;
  if (!d.settings.panel_channel_id) return notify(dt("applications.panel.needChannel"), true);
  if (!d.questions.length) return notify(dt("applications.panel.needQuestions"), true);
  if (!d.settings.review_channel_id) return notify(dt("applications.panel.needReview"), true);
  if (!logColorValid(d.settings.panel_color)) return notify(dt("logs.badColor"), true);
  ap.saving = true;
  ap.message = "";
  ap.messageKind = "saving";
  renderApplications();
  const data = await applicationRequest("/panel", {
    method: "POST",
    body: JSON.stringify({
      channel_id: d.settings.panel_channel_id,
      panel_title: d.settings.panel_title,
      panel_description: d.settings.panel_description,
      button_label: d.settings.button_label,
      panel_color: normalizeLogHex(d.settings.panel_color),
    }),
  });
  if (!data) return;
  ap.saving = false;
  applyApplicationsPayload(data);
  ap.message = dt("applications.panel.publishedMsg");
  ap.messageKind = "ok";
  pushRecent(dt("applications.panel.publishedMsg"));
  notify(dt("applications.panel.publishedMsg"));
  renderApplications();
  renderOverview();
}

async function addApplicationQuestion() {
  const ap = state.applications;
  if (!ap.data || ap.saving || !applicationGuard()) return;
  const nq = ap.newQuestion;
  if (!String(nq.label || "").trim()) return notify(dt("applications.q.needLabel"), true);
  ap.saving = true;
  renderApplications();
  const data = await applicationRequest("/questions", {
    method: "POST",
    body: JSON.stringify({ label: nq.label, help: nq.help, required: Boolean(nq.required) }),
  });
  if (!data) return;
  ap.saving = false;
  applyApplicationsPayload(data, { keepSettings: true });
  ap.newQuestion = { label: "", help: "", required: nq.required };
  pushRecent(dt("applications.q.saved"));
  notify(dt("applications.q.saved"));
  renderApplications();
}

async function saveApplicationQuestion(qId) {
  const ap = state.applications;
  const d = ap.data;
  if (!d || ap.saving || !applicationGuard()) return;
  const q = d.questions.find((x) => x.id === qId);
  if (!q) return;
  if (!String(q.label || "").trim()) return notify(dt("applications.q.needLabel"), true);
  ap.saving = true;
  renderApplications();
  const data = await applicationRequest(`/questions/${encodeURIComponent(qId)}`, {
    method: "PUT",
    body: JSON.stringify({ label: q.label, help: q.help, required: Boolean(q.required) }),
  });
  if (!data) return;
  ap.saving = false;
  applyApplicationsPayload(data, { keepSettings: true });
  pushRecent(dt("applications.q.saved"));
  notify(dt("applications.q.saved"));
  renderApplications();
}

async function deleteApplicationQuestion(qId) {
  const ap = state.applications;
  if (!ap.data || ap.saving || !applicationGuard()) return;
  if (!window.confirm(dt("applications.q.confirmDelete"))) return;
  ap.saving = true;
  renderApplications();
  const data = await applicationRequest(`/questions/${encodeURIComponent(qId)}`, { method: "DELETE" });
  if (!data) return;
  ap.saving = false;
  applyApplicationsPayload(data, { keepSettings: true });
  pushRecent(dt("applications.q.deleted"));
  notify(dt("applications.q.deleted"));
  renderApplications();
}

async function moveApplicationQuestion(qId, delta) {
  const ap = state.applications;
  const d = ap.data;
  if (!d || ap.saving || !applicationGuard()) return;
  const list = d.questions.slice();
  const index = list.findIndex((q) => q.id === qId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= list.length) return;
  const order = list.map((q) => q.id);
  [order[index], order[target]] = [order[target], order[index]];
  const byId = new Map(list.map((q) => [q.id, q]));
  d.questions = order.map((id) => byId.get(id)).filter(Boolean);
  ap.saving = true;
  renderApplications();
  const data = await applicationRequest("/questions/order", {
    method: "PUT",
    body: JSON.stringify({ order }),
  });
  if (!data) return;
  ap.saving = false;
  applyApplicationsPayload(data, { keepSettings: true });
  notify(dt("applications.q.reordered"));
  renderApplications();
}

const applicationsBodyEl = $("applicationsBody");
if (applicationsBodyEl) {
  applicationsBodyEl.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-ap-btn]");
    if (!btn) return;
    const kind = btn.dataset.apBtn;
    const qId = btn.dataset.q || "";
    if (kind === "publish") publishApplicationPanel();
    else if (kind === "save-settings") saveApplicationSettings();
    else if (kind === "add-question") addApplicationQuestion();
    else if (kind === "save-question") saveApplicationQuestion(qId);
    else if (kind === "delete-question") deleteApplicationQuestion(qId);
    else if (kind === "move-up") moveApplicationQuestion(qId, -1);
    else if (kind === "move-down") moveApplicationQuestion(qId, 1);
    else if (kind === "retry") loadApplications();
  });

  applicationsBodyEl.addEventListener("input", (e) => {
    const t = e.target;
    const ap = state.applications;
    const d = ap.data;
    if (!t?.dataset || !d) return;
    if (t.dataset.apNew && t.dataset.apNew !== "required") {
      ap.newQuestion[t.dataset.apNew] = String(t.value || "");
      return;
    }
    if (t.dataset.apText) {
      d.settings[t.dataset.apText] = String(t.value || "");
      return;
    }
    if (t.dataset.apQField) {
      const q = d.questions.find((x) => x.id === t.dataset.q);
      if (!q) return;
      const field = t.dataset.apQField;
      if (field === "label" || field === "help") {
        q[field] = String(t.value || "");
        const card = t.closest(".ap-question");
        const title = card?.querySelector(".tk-cat-title");
        if (field === "label" && title) title.textContent = q.label || "—";
      }
    }
  });

  applicationsBodyEl.addEventListener("change", (e) => {
    const t = e.target;
    const ap = state.applications;
    const d = ap.data;
    if (!t?.dataset || !d) return;
    if (t.dataset.apNew === "required") {
      ap.newQuestion.required = Boolean(t.checked);
      return;
    }
    if (t.dataset.apSelect) {
      d.settings[t.dataset.apSelect] = String(t.value || "");
      return;
    }
    if (t.dataset.apColor) {
      d.settings.panel_color = String(t.value || "#5865f2").toLowerCase();
      return;
    }
    if (t.dataset.apRole) {
      const field = t.dataset.apRole;
      const rid = String(t.dataset.role || "");
      if (!Array.isArray(d.settings[field])) return;
      const set = new Set(d.settings[field].map(String));
      if (t.checked) set.add(rid);
      else set.delete(rid);
      d.settings[field] = [...set];
      return;
    }
    if (t.dataset.apQField) {
      const q = d.questions.find((x) => x.id === t.dataset.q);
      if (!q) return;
      const field = t.dataset.apQField;
      if (field === "required") {
        q.required = Boolean(t.checked);
      }
    }
  });
}

/* ---------- Auto Reply ---------- */

function emptyAutoReplyState() {
  return {
    status: "idle",
    error: "",
    guildId: "",
    data: null,
    saving: false,
    message: "",
    messageKind: "",
    search: "",
    filter: "all",
    editing: null,
  };
}

function resetAutoReplyState() {
  state.autoReply = emptyAutoReplyState();
}

function autoReplyRuleView(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const responses = Array.isArray(src.responses) ? src.responses : [];
  const text = responses.find((r) => r && r.type !== "embed");
  const embed = responses.find((r) => r && r.type === "embed");
  const ids = (v) => (Array.isArray(v?.ids) ? v.ids.map(String) : []);
  return {
    id: String(src.id || ""),
    name: String(src.name || ""),
    enabled: src.enabled !== false,
    triggers: (Array.isArray(src.triggers) ? src.triggers : []).map(String),
    message: String(text?.text || ""),
    mention_user: Boolean(src.mention_user),
    embed: {
      title: String(embed?.title || ""),
      description: String(embed?.description || ""),
      color: String(embed?.color || "#5865f2"),
    },
    channels: { mode: ids(src.channels).length ? "only" : "all", ids: ids(src.channels) },
    roles: { mode: ids(src.roles).length ? "only" : "all", ids: ids(src.roles) },
    attachment: {
      exists: Boolean(src.attachment?.exists),
      version: String(src.attachment?.version || ""),
    },
  };
}

function autoReplyFromServer(data) {
  const src = data && typeof data === "object" ? data : {};
  return {
    rules: (Array.isArray(src.rules) ? src.rules : []).map(autoReplyRuleView),
    limits: src.limits || {},
    variables: Array.isArray(src.variables) ? src.variables : [],
    intents: { message_content: src.intents && typeof src.intents.message_content === "boolean" ? src.intents.message_content : null },
  };
}

function applyAutoReplyPayload(data) {
  const guildId = state.guildId ? String(state.guildId) : "";
  state.autoReply.data = autoReplyFromServer(data);
  state.autoReply.guildId = guildId;
  state.autoReply.status = "ready";
  state.autoReply.error = "";
}

async function loadAutoReply() {
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!guildId) {
    resetAutoReplyState();
    renderAutoReply();
    return;
  }
  if (state.autoReply.status !== "ready" || state.autoReply.guildId !== guildId) {
    resetAutoReplyState();
    state.autoReply.status = "loading";
    renderAutoReply();
  }
  try {
    const data = await apiFetch(`/api/guilds/${encodeURIComponent(guildId)}/auto-reply`);
    if (String(state.guildId) !== guildId) return;
    applyAutoReplyPayload(data);
  } catch (err) {
    if (String(state.guildId) !== guildId) return;
    state.autoReply.status = "error";
    state.autoReply.error = err.message || "Load failed";
    state.autoReply.data = null;
  }
  renderAutoReply();
  renderOverview();
}

function autoReplyNewDraft() {
  return {
    id: "",
    trigger: "",
    message: "",
    mention_user: false,
    embed: { title: "", description: "", color: "#5865f2" },
    channelIds: [],
    roleIds: [],
    file: null,
    fileName: "",
    removeAttachment: false,
    attachment: { exists: false, version: "" },
  };
}

function autoReplyEditDraft(rule) {
  return {
    id: rule.id,
    trigger: rule.triggers[0] || rule.name || "",
    message: rule.message,
    mention_user: rule.mention_user,
    embed: { ...rule.embed },
    channelIds: [...rule.channels.ids],
    roleIds: [...rule.roles.ids],
    file: null,
    fileName: "",
    removeAttachment: false,
    attachment: { ...rule.attachment },
  };
}

function autoReplyChannelChoices(selected) {
  const ids = (selected || []).map(String);
  const list = (state.channels || []).filter((c) => c.type === 0 || c.type === 5 || c.type === 15);
  const known = new Set(list.map((c) => String(c.id)));
  let html = list
    .map((c) => `<option value="${escapeHtml(String(c.id))}"${ids.includes(String(c.id)) ? " selected" : ""}>${channelPrefix(c.type)} ${escapeHtml(c.name)}</option>`)
    .join("");
  for (const id of ids) {
    if (!known.has(id)) html += `<option value="${escapeHtml(id)}" selected>${escapeHtml(dt("autoReply.missingItem", { id }))}</option>`;
  }
  return html || `<option disabled>${escapeHtml(dt("autoReply.noneLoaded"))}</option>`;
}

function autoReplyRoleChoices(selected) {
  const ids = (selected || []).map(String);
  const list = state.roles || [];
  const known = new Set(list.map((r) => String(r.id)));
  let html = list
    .map((r) => `<option value="${escapeHtml(String(r.id))}"${ids.includes(String(r.id)) ? " selected" : ""}>@${escapeHtml(r.name)}</option>`)
    .join("");
  for (const id of ids) {
    if (!known.has(id)) html += `<option value="${escapeHtml(id)}" selected>${escapeHtml(dt("autoReply.missingItem", { id }))}</option>`;
  }
  return html || `<option disabled>${escapeHtml(dt("autoReply.noneLoaded"))}</option>`;
}

function autoReplyEditorHtml(e, ro, busy) {
  const dis = ro || busy ? " disabled" : "";
  const color = logColorValid(e.embed.color) ? normalizeLogHex(e.embed.color) : "#5865f2";
  const hasImage = Boolean(e.file) || (e.attachment.exists && !e.removeAttachment);
  const imgSrc = e.attachment.exists && !e.removeAttachment
    ? `/api/guilds/${encodeURIComponent(String(state.guildId))}/auto-reply/rules/${encodeURIComponent(e.id)}/attachment?v=${encodeURIComponent(e.attachment.version)}`
    : "";
  const preview = e.file
    ? `<div class="ar-upload-file">🖼 ${escapeHtml(e.fileName)}</div>`
    : e.attachment.exists && !e.removeAttachment
      ? `<img class="ar-upload-preview" src="${escapeHtml(imgSrc)}" alt="" />`
      : "";
  return `<section class="panel-card ar-editor" id="arEditor">
    <div class="panel-head">
      <h3>${escapeHtml(dt(e.id ? "autoReply.form.titleEdit" : "autoReply.form.titleNew"))}</h3>
      <span class="badge brand">${escapeHtml(dt(e.id ? "autoReply.form.badgeEdit" : "autoReply.form.badgeNew"))}</span>
    </div>
    <div class="field">
      <label>${escapeHtml(dt("autoReply.form.trigger"))}</label>
      <input type="text" maxlength="200" data-ar-f="trigger" value="${escapeHtml(e.trigger)}" placeholder="${escapeHtml(dt("autoReply.form.triggerPh"))}"${dis} />
      <p class="hint">${escapeHtml(dt("autoReply.form.triggerHint"))}</p>
    </div>
    <div class="field">
      <label>${escapeHtml(dt("autoReply.form.message"))}</label>
      <textarea rows="4" maxlength="2000" data-ar-f="message" placeholder="${escapeHtml(dt("autoReply.form.messagePh"))}"${dis}>${escapeHtml(e.message)}</textarea>
      <p class="hint">${escapeHtml(dt("autoReply.variablesHint", { vars: "{mention} {user} {username} {server} {channel}" }))}</p>
    </div>
    <div class="ar-toggle-row">
      <div>
        <b>${escapeHtml(dt("autoReply.form.mention"))}</b>
        <p class="hint">${escapeHtml(dt("autoReply.form.mentionDesc"))}</p>
      </div>
      <label class="ar-switch">
        <input type="checkbox" data-ar-f="mention_user"${e.mention_user ? " checked" : ""}${dis} />
        <span class="ar-switch-track"></span>
      </label>
    </div>
    <div class="field">
      <label>${escapeHtml(dt("autoReply.form.attachment"))}</label>
      <div class="ar-upload">
        ${preview}
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-ar-file class="hidden" />
        <button type="button" class="btn secondary small" data-ar-btn="pick-file"${dis}>${escapeHtml(dt(hasImage ? "autoReply.form.attachmentReplace" : "autoReply.form.attachmentChoose"))}</button>
        ${hasImage ? `<button type="button" class="btn ghost small danger-text" data-ar-btn="remove-attachment"${dis}>${escapeHtml(dt("autoReply.form.attachmentRemove"))}</button>` : ""}
      </div>
      <p class="hint">${escapeHtml(dt("autoReply.form.attachmentHint"))}</p>
    </div>
    <div class="field">
      <label>${escapeHtml(dt("autoReply.form.embed"))}</label>
      <p class="hint">${escapeHtml(dt("autoReply.form.embedHint"))}</p>
      <div class="lv-grid-2">
        <div class="field">
          <label>${escapeHtml(dt("autoReply.embedTitle"))}</label>
          <input type="text" maxlength="256" data-ar-f="embedTitle" value="${escapeHtml(e.embed.title)}" placeholder="${escapeHtml(dt("autoReply.embedTitlePh"))}"${dis} />
        </div>
        <div class="field">
          <label>${escapeHtml(dt("autoReply.embedColor"))}</label>
          <input type="color" class="wl-color" data-ar-f="embedColor" value="${escapeHtml(color)}"${dis} />
        </div>
      </div>
      <div class="field">
        <label>${escapeHtml(dt("autoReply.embedDesc"))}</label>
        <textarea rows="3" maxlength="2000" data-ar-f="embedDescription"${dis}>${escapeHtml(e.embed.description)}</textarea>
      </div>
    </div>
    <div class="lv-grid-2">
      <div class="field">
        <label>${escapeHtml(dt("autoReply.form.enabledChannels"))}</label>
        <select multiple class="ar-ids" size="5" data-ar-ids="channelIds"${dis}>${autoReplyChannelChoices(e.channelIds)}</select>
        <p class="hint">${escapeHtml(dt("autoReply.form.enabledChannelsHint"))}</p>
      </div>
      <div class="field">
        <label>${escapeHtml(dt("autoReply.form.allowedRoles"))}</label>
        <select multiple class="ar-ids" size="5" data-ar-ids="roleIds"${dis}>${autoReplyRoleChoices(e.roleIds)}</select>
        <p class="hint">${escapeHtml(dt("autoReply.form.allowedRolesHint"))}</p>
      </div>
    </div>
    <div class="lv-actions">
      <button class="btn primary small" type="button" data-ar-btn="save"${dis}>${escapeHtml(dt(e.id ? "autoReply.form.save" : "autoReply.form.create"))}</button>
      <button class="btn secondary small" type="button" data-ar-btn="cancel"${busy ? " disabled" : ""}>${escapeHtml(dt("autoReply.form.cancel"))}</button>
      <span class="lv-status ${escapeHtml(busy ? "saving" : state.autoReply.messageKind)}">${escapeHtml(busy ? dt("autoReply.editor.saving") : state.autoReply.message || "")}</span>
    </div>
  </section>`;
}

function autoReplyRuleHtml(rule, ro, busy) {
  const dis = ro || busy ? " disabled" : "";
  const trigger = rule.triggers[0] || rule.name || rule.id;
  const hasEmbed = Boolean(rule.embed.title || rule.embed.description);
  const preview = rule.message || [rule.embed.title, rule.embed.description].filter(Boolean).join(" — ");
  const clipped = preview.length > 160 ? `${preview.slice(0, 159)}…` : preview;
  const channels = rule.channels.ids.length ? dt("autoReply.scope.onlyN", { n: rule.channels.ids.length }) : dt("autoReply.scope.all");
  const roles = rule.roles.ids.length ? dt("autoReply.scope.onlyN", { n: rule.roles.ids.length }) : dt("autoReply.form.everyone");
  const meta = [
    `${dt("autoReply.form.enabledChannels")}: ${channels}`,
    `${dt("autoReply.form.allowedRoles")}: ${roles}`,
  ];
  return `<article class="ar-rule${rule.enabled ? "" : " off"}">
    <div class="ar-rule-head">
      <div class="ar-rule-title">
        <b>${escapeHtml(trigger)}</b>
        <span class="badge ${rule.enabled ? "ok" : ""}">${escapeHtml(dt(rule.enabled ? "autoReply.card.on" : "autoReply.card.off"))}</span>
        ${hasEmbed ? `<span class="badge brand">${escapeHtml(dt("autoReply.card.embed"))}</span>` : ""}
        ${rule.attachment.exists ? `<span class="badge brand">${escapeHtml(dt("autoReply.card.image"))}</span>` : ""}
        ${rule.mention_user ? `<span class="badge brand">${escapeHtml(dt("autoReply.card.mention"))}</span>` : ""}
      </div>
      <div class="tk-cat-actions">
        <button class="btn secondary small" type="button" data-ar-btn="edit" data-id="${escapeHtml(rule.id)}"${dis}>${escapeHtml(dt("autoReply.card.edit"))}</button>
        <button class="btn ghost small" type="button" data-ar-btn="toggle" data-id="${escapeHtml(rule.id)}"${dis}>${escapeHtml(dt(rule.enabled ? "autoReply.card.disable" : "autoReply.card.enable"))}</button>
        <button class="btn ghost small danger-text" type="button" data-ar-btn="delete" data-id="${escapeHtml(rule.id)}"${dis}>${escapeHtml(dt("autoReply.card.delete"))}</button>
      </div>
    </div>
    <div class="ar-meta">${meta.map((m) => `<span>${escapeHtml(m)}</span>`).join("")}</div>
    ${clipped ? `<div class="ar-preview">${escapeHtml(clipped)}</div>` : ""}
  </article>`;
}

function autoReplyVisibleRules(rules) {
  const ar = state.autoReply;
  const q = String(ar.search || "").trim().toLowerCase();
  return (rules || []).filter((r) => {
    if (ar.filter === "enabled" && !r.enabled) return false;
    if (ar.filter === "disabled" && r.enabled) return false;
    if (!q) return true;
    const hay = [r.name, ...r.triggers, r.message, r.embed.title, r.embed.description].join(" ").toLowerCase();
    return hay.includes(q);
  });
}

function renderAutoReply() {
  const body = $("autoReplyBody");
  if (!body) return;
  const ar = state.autoReply;
  const d = ar.data;
  const ready = ar.status === "ready" && d;
  const rules = ready ? d.rules || [] : [];
  const enabledCount = rules.filter((r) => r.enabled).length;
  const badge = $("autoReplyBadge");
  if (badge) badge.textContent = ready ? dt("autoReply.badge", { n: rules.length }) : "—";
  const roBadge = $("autoReplyReadOnly");
  if (roBadge) roBadge.textContent = state.me?.authenticated ? "" : dt("autoReply.readOnly");
  const countEl = $("countAutoReply");
  if (countEl) countEl.textContent = ready ? String(enabledCount) : "0";

  if (!state.guildId) {
    body.innerHTML = `<div class="empty-state small">${escapeHtml(dt("autoReply.needServer"))}</div>`;
    return;
  }
  if (ar.status === "loading" && !d) {
    body.innerHTML = `<div class="empty-state small"><span class="tk-spinner"></span>${escapeHtml(dt("autoReply.loading"))}</div>`;
    return;
  }
  if (ar.status === "error" && !d) {
    body.innerHTML = `<div class="panel-card"><div class="empty-state small">${escapeHtml(dt("autoReply.loadError", { msg: ar.error || "?" }))}</div><div class="settings-actions"><button class="btn secondary small" type="button" data-ar-btn="retry">${escapeHtml(dt("autoReply.retry"))}</button></div></div>`;
    return;
  }
  if (!ready) {
    body.innerHTML = `<div class="empty-state small">${escapeHtml(dt("autoReply.loading"))}</div>`;
    return;
  }

  const ro = state.me?.authenticated ? "" : " disabled";
  const busy = Boolean(ar.saving);
  const intent = d.intents?.message_content;
  let intentCard = "";
  if (intent === false) {
    intentCard = `<section class="panel-card ar-intent">
      <h3>⚠ ${escapeHtml(dt("autoReply.intent.title"))}</h3>
      <p class="panel-desc">${escapeHtml(dt("autoReply.intent.desc"))}</p>
      <ol>
        <li>${escapeHtml(dt("autoReply.intent.step1"))}</li>
        <li>${escapeHtml(dt("autoReply.intent.step2"))}</li>
        <li>${escapeHtml(dt("autoReply.intent.step3"))}</li>
      </ol>
      <p class="hint">${escapeHtml(dt("autoReply.intent.after"))}</p>
    </section>`;
  } else if (intent === null) {
    intentCard = `<p class="hint">${escapeHtml(dt("autoReply.intent.unknown"))}</p>`;
  }

  const toolbar = `<div class="ar-toolbar">
    <div class="search-box">
      <span>⌕</span>
      <input type="search" data-ar-search value="${escapeHtml(ar.search)}" placeholder="${escapeHtml(dt("autoReply.searchPh"))}" autocomplete="off" />
    </div>
    <div class="filters">
      ${["all", "enabled", "disabled"].map((f) => `<button class="filter-btn${ar.filter === f ? " active" : ""}" data-ar-filter="${f}" type="button">${escapeHtml(dt(`filter.${f}`))}</button>`).join("")}
    </div>
    <button class="btn primary small ar-add" type="button" data-ar-btn="add"${ro || busy ? " disabled" : ""}>+ ${escapeHtml(dt("autoReply.addRule"))}</button>
  </div>`;

  const editor = ar.editing ? autoReplyEditorHtml(ar.editing, ro, busy) : "";
  const visible = autoReplyVisibleRules(rules);
  const list = visible.length
    ? visible.map((r) => autoReplyRuleHtml(r, ro, busy)).join("")
    : `<div class="empty-state small">${escapeHtml(dt(rules.length ? "autoReply.emptyFiltered" : "autoReply.empty"))}</div>`;

  body.innerHTML = `<div class="leveling-stack">${intentCard}${toolbar}${editor}<div class="ar-rules">${list}</div></div>`;
}

async function autoReplyRequest(path, options = {}) {
  const guildId = state.guildId ? String(state.guildId) : "";
  const ar = state.autoReply;
  if (!guildId) {
    notify(dt("autoReply.pickServer"), true);
    return null;
  }
  try {
    return await apiFetch(`/api/guilds/${encodeURIComponent(guildId)}/auto-reply${path}`, options);
  } catch (err) {
    ar.saving = false;
    ar.message = err.message || dt("autoReply.saveFailed");
    ar.messageKind = "error";
    notify(ar.message, true);
    renderAutoReply();
    return null;
  }
}

function autoReplyDraftPayload(e, existing) {
  const responses = [];
  const message = String(e.message || "").trim();
  if (message) responses.push({ type: "text", text: message });
  const title = String(e.embed.title || "").trim();
  const description = String(e.embed.description || "").trim();
  if (title || description) {
    responses.push({
      type: "embed",
      title,
      description,
      color: logColorValid(e.embed.color) ? normalizeLogHex(e.embed.color) : "#5865f2",
    });
  }
  const channels = [...(e.channelIds || [])].map(String);
  const roles = [...(e.roleIds || [])].map(String);
  return {
    name: String(e.trigger || "").slice(0, 80),
    enabled: existing ? existing.enabled !== false : true,
    match_type: "contains",
    ignore_case: true,
    triggers: [String(e.trigger || "").trim()],
    mention_user: Boolean(e.mention_user),
    response_mode: "fixed",
    responses,
    cooldown_seconds: 0,
    cooldown_scope: "rule",
    stop_after_match: true,
    ignore_bots: true,
    ignore_webhooks: true,
    channels: { mode: channels.length ? "only" : "all", ids: channels },
    roles: { mode: roles.length ? "only" : "all", ids: roles },
  };
}

async function saveAutoReplyRule() {
  const ar = state.autoReply;
  const e = ar.editing;
  if (!e || ar.saving) return;
  const guildId = state.guildId ? String(state.guildId) : "";
  if (!String(e.trigger || "").trim()) {
    ar.message = dt("autoReply.error.needTrigger");
    ar.messageKind = "error";
    notify(ar.message, true);
    renderAutoReply();
    return;
  }
  const existing = e.id ? (ar.data?.rules || []).find((r) => r.id === e.id) : null;
  const payload = autoReplyDraftPayload(e, existing);
  const keepsImage = Boolean(e.file) || (e.attachment.exists && !e.removeAttachment);
  if (!payload.responses.length && !keepsImage) {
    ar.message = dt("autoReply.error.needReply");
    ar.messageKind = "error";
    notify(ar.message, true);
    renderAutoReply();
    return;
  }
  ar.saving = true;
  ar.message = "";
  ar.messageKind = "";
  renderAutoReply();
  const isNew = !e.id;
  let data = await autoReplyRequest(isNew ? "/rules" : `/rules/${encodeURIComponent(e.id)}`, {
    method: isNew ? "POST" : "PUT",
    body: JSON.stringify(payload),
  });
  if (!data) return;
  const ruleId = data.rule?.id || e.id;
  let uploadError = "";
  try {
    if (e.file) {
      const res = await fetch(`/api/guilds/${encodeURIComponent(guildId)}/auto-reply/rules/${encodeURIComponent(ruleId)}/attachment`, {
        method: "POST",
        headers: { "Content-Type": e.file.type || "application/octet-stream" },
        body: e.file,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || dt("autoReply.saveFailed"));
      data = body;
    } else if (e.removeAttachment && e.attachment.exists) {
      data = await apiFetch(`/api/guilds/${encodeURIComponent(guildId)}/auto-reply/rules/${encodeURIComponent(ruleId)}/attachment`, { method: "DELETE" });
    }
  } catch (err) {
    uploadError = err.message || dt("autoReply.saveFailed");
  }
  ar.saving = false;
  ar.editing = null;
  applyAutoReplyPayload(data);
  if (uploadError) {
    ar.message = uploadError;
    ar.messageKind = "error";
    notify(uploadError, true);
  } else {
    ar.message = dt("autoReply.saved");
    ar.messageKind = "ok";
    pushRecent(dt("autoReply.saved"));
    notify(dt("autoReply.saved"));
  }
  renderAutoReply();
  renderOverview();
}

async function toggleAutoReplyRule(ruleId) {
  const ar = state.autoReply;
  const rule = (ar.data?.rules || []).find((r) => r.id === ruleId);
  if (!rule || ar.saving) return;
  ar.saving = true;
  renderAutoReply();
  const data = await autoReplyRequest(`/rules/${encodeURIComponent(ruleId)}`, {
    method: "PUT",
    body: JSON.stringify({ enabled: !rule.enabled }),
  });
  if (!data) return;
  ar.saving = false;
  applyAutoReplyPayload(data);
  const msg = dt(rule.enabled ? "autoReply.disabled" : "autoReply.enabled", { name: rule.triggers[0] || rule.name || "" });
  ar.message = msg;
  ar.messageKind = "ok";
  notify(msg);
  renderAutoReply();
  renderOverview();
}

async function deleteAutoReplyRule(ruleId) {
  const ar = state.autoReply;
  const rule = (ar.data?.rules || []).find((r) => r.id === ruleId);
  if (!rule || ar.saving) return;
  if (!window.confirm(dt("autoReply.confirmDelete", { name: rule.triggers[0] || rule.name || "" }))) return;
  ar.saving = true;
  renderAutoReply();
  const data = await autoReplyRequest(`/rules/${encodeURIComponent(ruleId)}`, { method: "DELETE" });
  if (!data) return;
  ar.saving = false;
  if (ar.editing && ar.editing.id === ruleId) ar.editing = null;
  applyAutoReplyPayload(data);
  ar.message = dt("autoReply.deleted");
  ar.messageKind = "ok";
  pushRecent(dt("autoReply.deleted"));
  notify(dt("autoReply.deleted"));
  renderAutoReply();
  renderOverview();
}

const autoReplyBodyEl = $("autoReplyBody");
if (autoReplyBodyEl) {
  autoReplyBodyEl.addEventListener("click", (e) => {
    const filterBtn = e.target.closest?.("[data-ar-filter]");
    if (filterBtn) {
      state.autoReply.filter = filterBtn.dataset.arFilter;
      renderAutoReply();
      return;
    }
    const btn = e.target.closest?.("[data-ar-btn]");
    if (!btn) return;
    const kind = btn.dataset.arBtn;
    const ar = state.autoReply;
    const id = btn.dataset.id || "";
    if (kind === "retry") loadAutoReply();
    else if (kind === "add") {
      if (!ar.data || ar.saving) return;
      ar.editing = autoReplyNewDraft();
      ar.message = "";
      ar.messageKind = "";
      renderAutoReply();
      const ed = $("arEditor");
      ed?.scrollIntoView({ behavior: "smooth", block: "start" });
      ed?.querySelector("[data-ar-f='trigger']")?.focus();
    } else if (kind === "cancel") {
      if (ar.saving) return;
      ar.editing = null;
      ar.message = "";
      ar.messageKind = "";
      renderAutoReply();
    } else if (kind === "save") saveAutoReplyRule();
    else if (kind === "edit") {
      if (!ar.data || ar.saving || !id) return;
      const rule = ar.data.rules.find((r) => r.id === id);
      if (!rule) return;
      ar.editing = autoReplyEditDraft(rule);
      ar.message = "";
      ar.messageKind = "";
      renderAutoReply();
      const ed = $("arEditor");
      ed?.scrollIntoView({ behavior: "smooth", block: "start" });
      ed?.querySelector("[data-ar-f='trigger']")?.focus();
    } else if (kind === "toggle") toggleAutoReplyRule(id);
    else if (kind === "delete") deleteAutoReplyRule(id);
    else if (kind === "pick-file") $("arEditor")?.querySelector("[data-ar-file]")?.click();
    else if (kind === "remove-attachment") {
      const ed = ar.editing;
      if (!ed) return;
      ed.file = null;
      ed.fileName = "";
      if (ed.attachment.exists) ed.removeAttachment = true;
      renderAutoReply();
    }
  });

  autoReplyBodyEl.addEventListener("input", (e) => {
    const t = e.target;
    const ar = state.autoReply;
    if (t?.dataset?.arSearch !== undefined) {
      ar.search = String(t.value || "");
      renderAutoReply();
      const again = autoReplyBodyEl.querySelector("[data-ar-search]");
      if (again) {
        again.focus();
        try { again.setSelectionRange(again.value.length, again.value.length); } catch { /* ignore */ }
      }
      return;
    }
    const ed = ar.editing;
    if (!ed || !t?.dataset) return;
    const field = t.dataset.arF;
    if (!field) return;
    if (field === "trigger" || field === "message") ed[field] = String(t.value || "");
    else if (field === "embedTitle") ed.embed.title = String(t.value || "");
    else if (field === "embedDescription") ed.embed.description = String(t.value || "");
    else if (field === "embedColor") ed.embed.color = normalizeLogHex(t.value || "#5865f2");
  });

  autoReplyBodyEl.addEventListener("change", (e) => {
    const t = e.target;
    const ar = state.autoReply;
    const ed = ar.editing;
    if (!ed || !t?.dataset) return;
    if (t.dataset.arFile !== undefined) {
      const file = (t.files && t.files[0]) || null;
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        notify(dt("autoReply.form.attachmentTooBig"), true);
        t.value = "";
        return;
      }
      if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type || "")) {
        notify(dt("autoReply.form.attachmentBad"), true);
        t.value = "";
        return;
      }
      ed.file = file;
      ed.fileName = file.name || "image";
      ed.removeAttachment = false;
      renderAutoReply();
      return;
    }
    if (t.dataset.arF === "mention_user") {
      ed.mention_user = Boolean(t.checked);
      return;
    }
    if (t.dataset.arF === "embedColor") {
      ed.embed.color = normalizeLogHex(t.value || "#5865f2");
      return;
    }
    if (t.dataset.arIds) {
      const field = t.dataset.arIds;
      if (Array.isArray(ed[field])) ed[field] = [...(t.selectedOptions || [])].map((o) => String(o.value));
    }
  });
}

/* ---------- Status ---------- */

function renderStatus(status) {
  state.lastStatus = status;
  const bot = status.bot || {};
  const online = Boolean(bot.online);
  const dotClass = online ? "online" : "offline";

  $("liveDot").className = `status-dot ${dotClass}`;
  $("sidebarDot").className = `status-dot ${dotClass}`;
  $("liveText").textContent = online
    ? `${dt("live.online")} · ${bot.username || ""}`
    : bot.error
      ? `${dt("live.offline")} · ${bot.error}`
      : dt("live.offline");
  $("sidebarStatusText").textContent = online ? dt("status.online") : dt("status.offline");

  $("statBotStatus").textContent = online ? dt("stat.online") : dt("stat.offline");
  $("statBotName").textContent = bot.username || dt("stat.notConnected");
  $("statLatency").textContent = online && Number.isFinite(bot.latencyMs) ? `${bot.latencyMs} ms` : "—";
  renderOverview();

  const landingDot = $("landingDot");
  if (landingDot) {
    landingDot.className = `status-dot ${dotClass}`;
    $("landingStatus").textContent = online ? "Online" : "Offline";
    // Real numbers from the bot status heartbeat: servers the bot is in and their members.
    const setLandingNumber = (id, value) => {
      const el = $(id);
      if (!el) return;
      const n = Number(value);
      el.textContent = online && value !== null && value !== undefined && Number.isFinite(n) && n >= 0
        ? n.toLocaleString("en-US")
        : "—";
    };
    const guildsCount = Number(bot.guilds);
    const membersTotal = Number.isFinite(Number(bot.users))
      ? Number(bot.users)
      : Object.values(bot.guildMembers || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
    setLandingNumber("landingServers", guildsCount);
    setLandingNumber("landingMembers", membersTotal);
    // The preview window on the right shows the same live numbers, not fixed demo values.
    setLandingNumber("artServers", guildsCount);
    setLandingNumber("artUsers", membersTotal);
    const artDot = $("artDot");
    if (artDot) artDot.className = `status-dot ${dotClass}`;
    const artStatus = $("artStatus");
    if (artStatus) artStatus.textContent = online ? "Online" : "Offline";
    const artBotName = $("artBotName");
    if (artBotName) artBotName.textContent = bot.username || "DevBot";
    const artLatency = $("artLatency");
    if (artLatency) artLatency.textContent = online && Number.isFinite(bot.latencyMs) ? `${bot.latencyMs} ms` : "—";
  }
}

async function loadStatus() {
  try {
    const status = await apiFetch("/api/status");
    state.botOnline = Boolean(status.bot?.online);
    renderStatus(status);
  } catch {
    state.botOnline = false;
    $("liveDot").className = "status-dot offline";
    $("liveText").textContent = dt("live.unreachable");
  }
  // Check faster while the bot is offline so the page recovers on its own.
  clearTimeout(state.statusTimer);
  state.statusTimer = setTimeout(loadStatus, state.botOnline ? 25_000 : 8_000);
}

/* ---------- Refresh ---------- */

$("refreshBtn").addEventListener("click", async () => {
  await Promise.all([loadCommands(), loadGuilds(), loadStatus(), loadMembers()]);
  await loadLeveling();
  await loadWelcome();
  await loadApplications();
  await loadAutoReply();
  notify("Dashboard refreshed.");
});

/* ---------- Boot ---------- */

// True when the URL itself asks for the dashboard (a tab hash or the preview link).
function urlWantsDashboard() {
  return (
    Boolean(readRouteTab(window.location.hash)) ||
    window.location.hash === "#dashboard" ||
    new URLSearchParams(window.location.search).get("view") === "dashboard"
  );
}

(async () => {
  // Restore the page from the URL/localStorage before any data loads, so the
  // dashboard never falls back to Overview during a refresh.
  setTab(initialTab(), { updateUrl: false });
  applyDashboardLanguage(state.dashLang);
  renderRecent();
  handleAuthRedirect();
  const wantDashboard = urlWantsDashboard();
  // Show the shell first when the URL points to a dashboard page, so a reload
  // never leaves a blank screen while the data loads.
  if (wantDashboard) showView("app");
  let authenticated = false;
  try {
    await loadMe();
    authenticated = Boolean(state.me?.authenticated);
  } catch {
    authenticated = false;
  }
  if (authenticated || wantDashboard) showView("app");
  else showView("landing");
  // Restore the tab and the selected server again after the data arrives.
  const restoredTab = initialTab();
  if (restoredTab !== state.tab) setTab(restoredTab, { updateUrl: false });
  for (const step of [loadStatus, loadGuilds, loadCommands]) {
    try {
      await step();
    } catch {
      // One failed request must not hide the dashboard.
    }
  }
  if (state.view === "app") {
    const routeTab = readRouteTab(window.location.hash);
    if (routeTab && routeTab !== state.tab) setTab(routeTab, { updateUrl: false });
    showView("app");
  }
})();
