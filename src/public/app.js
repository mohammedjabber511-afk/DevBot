"use strict";

const state = {
  commands: [],
  guilds: [],
  guildId: localStorage.getItem("devbot_guild_id") || "",
  roles: [],
  channels: [],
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
    res = await fetch(url, { ...options, headers });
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
  if (!state.recent.length) {
    el.innerHTML = `<div class="empty-state small">${escapeHtml(dt("recent.empty"))}</div>`;
    return;
  }
  el.innerHTML = state.recent
    .map((r) => `<div class="recent-item"><b>${escapeHtml(r.text)}</b><span>${escapeHtml(r.at)}</span></div>`)
    .join("");
}

/* ---------- Navigation ---------- */

function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === `tab-${tab}`));
  const meta = TAB_META[tab] || TAB_META.overview;
  $("pageTitle").textContent = dt(meta.titleKey);
  $("pageSubtitle").textContent = dt(meta.subKey);
  closeSidebar();
}

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => setTab(btn.dataset.tab));
});

document.querySelectorAll("[data-open-tab]").forEach((btn) => {
  btn.addEventListener("click", () => setTab(btn.dataset.openTab));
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

async function loadGuildRolesAndChannels() {
  if (!state.guildId) {
    state.roles = [];
    state.channels = [];
    Object.values(state.pickers).forEach((p) => p.render());
    renderSettings();
    return;
  }
  try {
    const id = encodeURIComponent(String(state.guildId));
    const [roles, channels] = await Promise.all([
      apiFetch(`/api/discord/guilds/${id}/roles`),
      apiFetch(`/api/discord/guilds/${id}/channels`),
    ]);
    state.roles = roles;
    state.channels = channels;
  } catch (err) {
    state.roles = [];
    state.channels = [];
    notify(`Server fetch failed: ${err.message}`, true);
  }
  Object.values(state.pickers).forEach((p) => p.render());
  await loadGuildSettings();
  await loadAutomod();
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
  window.history.replaceState({}, "", window.location.pathname);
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
    "stat.botStatus": "Bot status",
    "stat.latency": "Latency",
    "stat.latencySub": "WebSocket ping",
    "stat.servers": "Servers",
    "stat.serversSub": "Reached by the bot",
    "stat.commands": "Commands",
    "stat.commandsSub": "Enabled / total",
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
    "am.selectChannels": "Select channels (Ctrl for more)",
    "am.selectRoles": "Select roles (Ctrl for more)",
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
    "am.spamNote": "Discord detects fast repeated messages automatically. No extra settings are needed.",
    "am.saved": "saved",
    "am.enabled": "enabled",
    "am.disabled": "disabled",
    "am.err.keywords": "Add at least one keyword first.",
    "am.err.mention": "Mention limit must be from 1 to 75.",
    "am.other": "Other rules in this server",
    "am.delete": "Delete",
    "am.deleteConfirm": "Delete this AutoMod rule?",
    "am.deleted": "Rule deleted.",
  },
  ar: {
    "brand.sub": "لوحة التحكم",
    "nav.workspace": "مساحة العمل",
    "nav.overview": "نظرة عامة",
    "nav.general": "عام",
    "nav.automod": "الحماية التلقائية",
    "nav.generalCommands": "الأوامر العامة",
    "nav.moderation": "الإشراف",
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
    "stat.botStatus": "حالة البوت",
    "stat.latency": "زمن الاستجابة",
    "stat.latencySub": "بينج الاتصال",
    "stat.servers": "السيرفرات",
    "stat.serversSub": "السيرفرات التي وصل لها البوت",
    "stat.commands": "الأوامر",
    "stat.commandsSub": "المفعل / الكل",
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
    "am.selectChannels": "اختر القنوات (Ctrl لأكثر من واحد)",
    "am.selectRoles": "اختر الرتب (Ctrl لأكثر من واحد)",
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
    "am.spamNote": "ديسكورد يكتشف الرسائل المتكررة بسرعة تلقائيًا. ما يحتاج إعدادات إضافية.",
    "am.saved": "تم الحفظ",
    "am.enabled": "مفعل",
    "am.disabled": "موقوف",
    "am.err.keywords": "أضف كلمة واحدة على الأقل أول.",
    "am.err.mention": "حد المنشنات لازم يكون من 1 إلى 75.",
    "am.other": "قواعد ثانية في هذا السيرفر",
    "am.delete": "حذف",
    "am.deleteConfirm": "تحذف قاعدة AutoMod هذه؟",
    "am.deleted": "تم حذف القاعدة.",
  },
  de: {
    "brand.sub": "Systemsteuerung",
    "nav.workspace": "Arbeitsbereich",
    "nav.overview": "Übersicht",
    "nav.general": "Allgemein",
    "nav.automod": "Auto-Mod",
    "nav.generalCommands": "Allgemeine Befehle",
    "nav.moderation": "Moderation",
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
    "stat.botStatus": "Bot-Status",
    "stat.latency": "Latenz",
    "stat.latencySub": "WebSocket-Ping",
    "stat.servers": "Server",
    "stat.serversSub": "Vom Bot erreicht",
    "stat.commands": "Befehle",
    "stat.commandsSub": "Aktiv / Gesamt",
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
    "am.selectChannels": "Kanäle wählen (Strg für mehrere)",
    "am.selectRoles": "Rollen wählen (Strg für mehrere)",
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
    "am.spamNote": "Discord erkennt schnelle Wiederholungen automatisch. Keine weiteren Einstellungen nötig.",
    "am.saved": "gespeichert",
    "am.enabled": "aktiviert",
    "am.disabled": "deaktiviert",
    "am.err.keywords": "Füge zuerst mindestens ein Wort hinzu.",
    "am.err.mention": "Mention-Limit muss zwischen 1 und 75 liegen.",
    "am.other": "Andere Regeln in diesem Server",
    "am.delete": "Löschen",
    "am.deleteConfirm": "Diese AutoMod-Regel löschen?",
    "am.deleted": "Regel gelöscht.",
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
  { key: "spam", nameKey: "am.spam.name", descKey: "am.spam.desc", glyph: "⚡", triggerType: 3 },
  { key: "links", nameKey: "am.links.name", descKey: "am.links.desc", glyph: "🔗", triggerType: 1, allow: true, allowKey: "am.links.allow", regex: AUTOMOD_LINK_REGEX },
  { key: "mentions", nameKey: "am.mentions.name", descKey: "am.mentions.desc", glyph: "@", triggerType: 5, mention: true },
  { key: "caps", nameKey: "am.caps.name", descKey: "am.caps.desc", glyph: "Aa", triggerType: 1, regex: AUTOMOD_CAPS_REGEX },
  { key: "invites", nameKey: "am.invites.name", descKey: "am.invites.desc", glyph: "✉", triggerType: 1, regex: AUTOMOD_INVITE_REGEX },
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
  const mins = Number(draft.timeoutMin) || 0;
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
    exempt_roles: (draft.exemptRoles || []).map(String).filter((id) => /^\d{1,25}$/.test(id)),
    exempt_channels: (draft.exemptChannels || []).map(String).filter((id) => /^\d{1,25}$/.test(id)),
  };
}

async function saveAutomodFeature(feature, draft) {
  const rule = automodRuleFor(feature.key);
  if (!rule && !draft.enabled) return;
  if (!state.guildId || !state.me?.authenticated) throw new Error(dt("am.loginToChange"));
  const payload = automodPayload(feature, draft);
  const base = `/api/discord/guilds/${encodeURIComponent(String(state.guildId))}/automod`;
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
}

async function commitAutomod(key) {
  if (!state.me?.authenticated) {
    renderAutomod();
    return;
  }
  const feature = AUTOMOD_FEATURES.find((f) => f.key === key);
  const draft = state.automodDraft[key];
  if (!feature || !draft) return;
  try {
    await saveAutomodFeature(feature, draft);
    notify(`${dt(feature.nameKey)}: ${dt("am.saved")}`);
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
  const roleOptions = (state.roles || [])
    .map((r) => {
      const id = String(r.id);
      return `<option value="${escapeHtml(id)}" ${draft.exemptRoles.includes(id) ? "selected" : ""}>@${escapeHtml(r.name)}</option>`;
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
    fields.push(`<p class="am-note">${escapeHtml(dt("am.spamNote"))}</p>`);
  }

  const actionsHtml = `
    <div class="am-grid2">
      <div>
        <div class="am-label">${escapeHtml(dt("am.exemptChannels"))}</div>
        <select multiple class="am-multi" data-am-exempt-channels="${key}" ${dis} title="${escapeHtml(dt("am.selectChannels"))}">
          ${channelOptions(state.channels || [], draft.exemptChannels)}
        </select>
      </div>
      <div>
        <div class="am-label">${escapeHtml(dt("am.exemptRoles"))}</div>
        <select multiple class="am-multi" data-am-exempt-roles="${key}" ${dis} title="${escapeHtml(dt("am.selectRoles"))}">
          ${roleOptions}
        </select>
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
        <div class="am-action ${Number(draft.timeoutMin) > 0 ? "active" : ""}">
          <div class="am-act-main"><span class="am-act-ico">◷</span><span>${escapeHtml(dt("am.timeout"))}</span></div>
          <input type="number" min="0" max="40320" data-am-timeout="${key}" value="${Number(draft.timeoutMin) || 0}" ${dis} aria-label="${escapeHtml(dt("am.timeoutDuration"))}" />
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

  if (!state.guildId) {
    el.innerHTML = `<div class="empty-state small">${escapeHtml(readOnly ? dt("am.loginNeeded") : dt("am.selectServer"))}</div>`;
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
  $("automodList").innerHTML = `<div class="empty-state small">${escapeHtml(dt("am.loading"))}</div>`;
  try {
    state.automod = await apiFetch(`/api/discord/guilds/${encodeURIComponent(String(state.guildId))}/automod`);
  } catch (err) {
    state.automod = [];
    notify(`AutoMod: ${err.message}`, true);
  }
  AUTOMOD_FEATURES.forEach((f) => {
    state.automodDraft[f.key] = automodDraftFromRule(automodRuleFor(f.key));
  });
  renderAutomod();
}

$("automodList").addEventListener("click", async (e) => {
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

  const card = t.closest("[data-am-key]");
  if (!card) return;
  const key = card.dataset.amKey;
  const draft = state.automodDraft[key];
  if (!draft) return;

  if ("amLimit" in t.dataset) draft.limit = Number(t.value) || 5;
  if ("amRaid" in t.dataset) draft.raid = t.checked;
  if ("amAlert" in t.dataset) draft.alertChannel = t.value;
  if ("amTimeout" in t.dataset) draft.timeoutMin = Math.max(0, Math.min(40320, Number(t.value) || 0));
  if ("amExemptChannels" in t.dataset) draft.exemptChannels = Array.from(t.selectedOptions).map((o) => o.value);
  if ("amExemptRoles" in t.dataset) draft.exemptRoles = Array.from(t.selectedOptions).map((o) => o.value);
  await commitAutomod(key);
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

async function loadGuilds() {
  if (!state.me?.authenticated) {
    state.guilds = [];
    state.guildId = "";
    localStorage.removeItem("devbot_guild_id");
    guildSelect.innerHTML = `<option value="">${escapeHtml(dt("server.login"))}</option>`;
    guildSelect.disabled = true;
    state.roles = [];
    state.channels = [];
    state.settings = { auto_role_id: "", language: state.dashLang };
    state.automod = [];
    Object.values(state.pickers).forEach((p) => p.render());
    renderSettings();
    resetAutomodDrafts();
    renderAutomod();
    return;
  }
  try {
    state.guilds = state.me.guilds
      .filter((g) => g.manageable && g.botPresent)
      .map((g) => ({ id: g.id, name: g.name, icon: g.icon }));
    if (!state.guilds.length) {
      state.guildId = "";
      localStorage.removeItem("devbot_guild_id");
      guildSelect.innerHTML = `<option value="">${escapeHtml(dt("server.none"))}</option>`;
      guildSelect.disabled = true;
      state.roles = [];
      state.channels = [];
      state.settings = { auto_role_id: "", language: state.dashLang };
      Object.values(state.pickers).forEach((p) => p.render());
      renderSettings();
      resetAutomodDrafts();
      renderAutomod();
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

  const enabled = state.commands.filter((c) => c.enabled).length;
  $("statCommands").textContent = state.commands.length ? `${enabled} / ${state.commands.length}` : "—";
  $("statCommandsSub").textContent = state.commands.length
    ? dt("stat.disabledSub", { n: state.commands.length - enabled })
    : dt("stat.notLoaded");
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

/* ---------- Status ---------- */

function renderStatus(status) {
  state.lastStatus = status;
  const bot = status.bot || {};
  const panel = status.panel || {};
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
  $("statGuilds").textContent = online ? String(bot.guilds ?? 0) : "—";

  const landingDot = $("landingDot");
  if (landingDot) {
    landingDot.className = `status-dot ${dotClass}`;
    $("landingStatus").textContent = online ? "Online" : "Offline";
    $("landingServers").textContent = online ? String(bot.guilds ?? 0) : "—";
    if (panel.commandCount) $("landingCommands").textContent = String(panel.commandCount);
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
  await Promise.all([loadCommands(), loadGuilds(), loadStatus()]);
  notify("Dashboard refreshed.");
});

/* ---------- Boot ---------- */

(async () => {
  applyDashboardLanguage(state.dashLang);
  renderRecent();
  handleAuthRedirect();
  await loadMe();
  await loadStatus();
  await loadGuilds();
  await loadCommands();
  const wantDashboard = window.location.hash === "#dashboard" || new URLSearchParams(window.location.search).get("view") === "dashboard";
  if (state.me?.authenticated || wantDashboard) showView("app");
  else showView("landing");
})();
