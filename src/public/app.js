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
  view: null,
};

const $ = (id) => document.getElementById(id);

const guildSelect = $("guildSelect");

const TAB_META = {
  overview: { title: "Overview", subtitle: "Monitor your bot and manage every command." },
  general: { title: "General", subtitle: "Auto role and bot language for the selected server." },
  automod: { title: "Auto Mod", subtitle: "Discord AutoMod rules for the selected server." },
  "general-cmds": { title: "General Commands", subtitle: "Enable, disable, and configure general commands." },
  "mod-cmds": { title: "Moderation Commands", subtitle: "Protect your server with moderation tools." },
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
    el.innerHTML = `<div class="empty-state small">No changes yet in this session.</div>`;
    return;
  }
  el.innerHTML = state.recent
    .map((r) => `<div class="recent-item"><b>${escapeHtml(r.text)}</b><span>${escapeHtml(r.at)}</span></div>`)
    .join("");
}

/* ---------- Navigation ---------- */

function setTab(tab) {
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === `tab-${tab}`));
  const meta = TAB_META[tab] || TAB_META.overview;
  $("pageTitle").textContent = meta.title;
  $("pageSubtitle").textContent = meta.subtitle;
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
  return apiFetch(`/api/commands/${encodeURIComponent(name)}`, {
    method: "PUT",
    body: JSON.stringify(patch),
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
  renderSettings();
}

function renderSettings() {
  const select = $("autoRoleSelect");
  const readOnly = !state.me?.authenticated;
  const current = state.settings?.auto_role_id || "";
  const roles = state.roles || [];
  const hasCurrent = current && roles.some((r) => String(r.id) === String(current));
  select.innerHTML =
    `<option value="">No auto role</option>` +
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
    pushRecent(autoRoleId ? "Auto role saved" : "Auto role removed");
    notify(autoRoleId ? "Auto role saved." : "Auto role removed.");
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
      renderSettings();
      pushRecent(`Bot language set to ${btn.querySelector("b")?.textContent || language}`);
      notify(`Bot language set to ${btn.querySelector("b")?.textContent || language}.`);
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
    el.innerHTML = `<div class="empty-state small">Could not load your Discord account.</div>`;
    return;
  }
  if (!me.authenticated) {
    const addBtn = me.inviteBase
      ? `<a class="btn primary small" href="${escapeHtml(me.inviteBase)}" target="_blank" rel="noopener">Add DevBot</a>`
      : "";
    el.innerHTML = `<div class="guild-item"><span class="guild-icon fallback">?</span><b>Login with Discord to see your servers</b>${addBtn}</div>
      <div class="empty-state small">You can add DevBot to a server with Discord OAuth2 without login. Login to change settings.</div>`;
    return;
  }
  const manageable = me.guilds.filter((g) => g.manageable);
  if (!manageable.length) {
    el.innerHTML = `<div class="empty-state small">You do not have Administrator or Manage Server permission in any server.</div>`;
    return;
  }
  el.innerHTML = manageable
    .map((g) => {
      const icon = g.icon
        ? `<img class="guild-icon" src="https://cdn.discordapp.com/icons/${escapeHtml(g.id)}/${escapeHtml(g.icon)}.png?size=64" alt="" />`
        : `<span class="guild-icon fallback">${escapeHtml(String(g.name || "?").slice(0, 1).toUpperCase())}</span>`;
      let action;
      if (g.botPresent) action = `<span class="badge ok">Bot is in</span>`;
      else if (g.inviteUrl) action = `<a class="btn primary small" href="${escapeHtml(g.inviteUrl)}" target="_blank" rel="noopener">Add DevBot</a>`;
      else action = `<span class="badge">Need Manage Server</span>`;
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

/* ---------- Auto Mod (Discord built-in rules) ---------- */

const AUTOMOD_TYPE_LABELS = { 1: "Keyword", 3: "Spam", 4: "Keyword preset", 5: "Mention spam" };
const AUTOMOD_PRESET_LABELS = { 1: "Profanity", 2: "Sexual content", 3: "Slurs" };

function describeAutomodRule(rule) {
  const meta = rule.trigger_metadata || {};
  const parts = [];
  if (rule.trigger_type === 1) {
    const keywords = meta.keyword_filter || [];
    if (keywords.length) {
      parts.push(`${keywords.length} keyword${keywords.length === 1 ? "" : "s"}: ${keywords.slice(0, 5).join(", ")}${keywords.length > 5 ? "…" : ""}`);
    }
    if ((meta.regex_patterns || []).length) parts.push(`${meta.regex_patterns.length} regex`);
    if ((meta.allow_list || []).length) parts.push(`${meta.allow_list.length} allowed`);
  } else if (rule.trigger_type === 4) {
    const presets = (meta.presets || []).map((p) => AUTOMOD_PRESET_LABELS[p] || String(p));
    if (presets.length) parts.push(presets.join(", "));
    if ((meta.allow_list || []).length) parts.push(`${meta.allow_list.length} allowed`);
  } else if (rule.trigger_type === 5) {
    parts.push(`Limit ${meta.mention_total_limit ?? "?"} mentions`);
    if (meta.mention_raid_protection) parts.push("Raid protection");
  } else if (rule.trigger_type === 3) {
    parts.push("Fast repeated messages");
  }
  const actions = (rule.actions || []).map((a) => {
    if (a.type === 1) return "Block message";
    if (a.type === 2) return `Alert <#${a.metadata?.channel_id}>`;
    if (a.type === 3) return `Timeout ${Math.round((a.metadata?.duration_seconds || 0) / 60)} min`;
    return "Action";
  });
  const exempt = [];
  if ((rule.exempt_roles || []).length) exempt.push(`${rule.exempt_roles.length} exempt role${rule.exempt_roles.length === 1 ? "" : "s"}`);
  if ((rule.exempt_channels || []).length) exempt.push(`${rule.exempt_channels.length} exempt channel${rule.exempt_channels.length === 1 ? "" : "s"}`);
  return [parts.join(" · "), actions.join(" · "), exempt.join(" · ")].filter(Boolean).join(" — ");
}

function fillAutomodForm() {
  const roles = state.roles || [];
  const channels = state.channels || [];
  const alert = $("automodAlertChannel");
  const prevAlert = alert.value;
  alert.innerHTML =
    `<option value="">No alert channel</option>` +
    channels
      .filter((c) => c.type === 0 || c.type === 5)
      .map((c) => `<option value="${escapeHtml(String(c.id))}">${channelPrefix(c.type)} ${escapeHtml(c.name)}</option>`)
      .join("");
  alert.value = prevAlert;

  const exRoles = $("automodExemptRoles");
  const selectedRoles = new Set(Array.from(exRoles.selectedOptions).map((o) => o.value));
  exRoles.innerHTML = roles
    .map((r) => `<option value="${escapeHtml(String(r.id))}">@${escapeHtml(r.name)}</option>`)
    .join("");
  Array.from(exRoles.options).forEach((o) => {
    o.selected = selectedRoles.has(o.value);
  });

  const exChannels = $("automodExemptChannels");
  const selectedChannels = new Set(Array.from(exChannels.selectedOptions).map((o) => o.value));
  exChannels.innerHTML = channels
    .map((c) => `<option value="${escapeHtml(String(c.id))}">${channelPrefix(c.type)} ${escapeHtml(c.name)}</option>`)
    .join("");
  Array.from(exChannels.options).forEach((o) => {
    o.selected = selectedChannels.has(o.value);
  });
}

function updateAutomodFields() {
  const type = $("automodType").value;
  document.querySelectorAll("[data-automod-when]").forEach((el) => {
    el.classList.toggle("hidden", !el.dataset.automodWhen.split(",").includes(type));
  });
}

function renderAutomod() {
  const el = $("automodList");
  const rules = state.automod || [];
  const readOnly = !state.me?.authenticated;
  const locked = readOnly || !state.guildId;
  $("countAutomod").textContent = String(rules.length);
  $("automodCount").textContent = `${rules.length} rule${rules.length === 1 ? "" : "s"}`;
  $("automodToggleForm").disabled = locked;
  const form = $("automodForm");
  form.querySelectorAll("input, select, textarea, button").forEach((f) => {
    f.disabled = locked;
  });
  if (locked) form.classList.add("hidden");

  if (!state.guildId) {
    el.innerHTML = `<div class="empty-state small">${readOnly ? "Login with Discord to manage AutoMod rules." : "Select a server first."}</div>`;
    return;
  }
  if (!rules.length) {
    el.innerHTML = `<div class="empty-state small">No AutoMod rules yet. Create one below.</div>`;
    return;
  }
  el.innerHTML = rules
    .map((rule) => {
      const id = escapeHtml(String(rule.id));
      const typeLabel = AUTOMOD_TYPE_LABELS[rule.trigger_type] || "Rule";
      return `<div class="automod-card ${rule.enabled ? "" : "disabled"}">
        <div class="automod-main">
          <b>${escapeHtml(rule.name || "AutoMod rule")}</b>
          <small>${escapeHtml(describeAutomodRule(rule))}</small>
        </div>
        <div class="automod-badges">
          <span class="badge brand">${escapeHtml(typeLabel)}</span>
          <span class="badge ${rule.enabled ? "ok" : ""}">${rule.enabled ? "Enabled" : "Disabled"}</span>
        </div>
        <div class="automod-controls">
          <label class="switch" title="${readOnly ? "Login with Discord to change settings" : "Enable / disable rule"}">
            <input type="checkbox" data-automod-toggle="${id}" ${rule.enabled ? "checked" : ""} ${readOnly ? "disabled" : ""} />
            <span class="slider"></span>
          </label>
          <button class="icon-btn danger" type="button" data-automod-delete="${id}" title="${readOnly ? "Login with Discord to change settings" : "Delete rule"}" ${readOnly ? "disabled" : ""}>🗑</button>
        </div>
      </div>`;
    })
    .join("");
}

async function loadAutomod() {
  if (!state.guildId) {
    state.automod = [];
    fillAutomodForm();
    renderAutomod();
    return;
  }
  $("automodList").innerHTML = `<div class="empty-state small">Loading…</div>`;
  try {
    state.automod = await apiFetch(`/api/discord/guilds/${encodeURIComponent(String(state.guildId))}/automod`);
  } catch (err) {
    state.automod = [];
    notify(`AutoMod fetch failed: ${err.message}`, true);
  }
  fillAutomodForm();
  renderAutomod();
}

$("automodToggleForm").addEventListener("click", () => {
  if (!state.me?.authenticated) {
    notify("Login with Discord to change settings.", true);
    return;
  }
  if (!state.guildId) {
    notify("Select a server first.", true);
    return;
  }
  $("automodForm").classList.toggle("hidden");
  updateAutomodFields();
});

$("automodType").addEventListener("change", updateAutomodFields);

$("automodForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.me?.authenticated) {
    notify("Login with Discord to change settings.", true);
    return;
  }
  if (!state.guildId) {
    notify("Select a server first.", true);
    return;
  }
  const type = Number($("automodType").value);
  const name = $("automodName").value.trim();
  if (!name) {
    notify("Enter a rule name.", true);
    return;
  }
  const splitList = (value) =>
    String(value || "")
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  const trigger_metadata = {};
  if (type === 1) {
    trigger_metadata.keyword_filter = splitList($("automodKeywords").value);
    trigger_metadata.regex_patterns = splitList($("automodRegex").value);
    trigger_metadata.allow_list = splitList($("automodAllow").value);
    if (!trigger_metadata.keyword_filter.length) {
      notify("Add at least one keyword.", true);
      return;
    }
  } else if (type === 4) {
    trigger_metadata.presets = [1, 2, 3].filter((n) => $(`automodPreset${n}`).checked);
    trigger_metadata.allow_list = splitList($("automodAllow").value);
    if (!trigger_metadata.presets.length) {
      notify("Pick at least one preset.", true);
      return;
    }
  } else if (type === 5) {
    trigger_metadata.mention_total_limit = Number($("automodMentionLimit").value || 5);
    trigger_metadata.mention_raid_protection = $("automodRaid").checked;
  }

  const actions = [{ type: 1 }];
  const alertChannel = $("automodAlertChannel").value;
  if (alertChannel) actions.push({ type: 2, metadata: { channel_id: alertChannel } });
  const timeoutMinutes = Number($("automodTimeout").value || 0);
  if (Number.isFinite(timeoutMinutes) && timeoutMinutes > 0) {
    actions.push({ type: 3, metadata: { duration_seconds: Math.round(timeoutMinutes * 60) } });
  }
  const exempt_roles = Array.from($("automodExemptRoles").selectedOptions).map((o) => o.value);
  const exempt_channels = Array.from($("automodExemptChannels").selectedOptions).map((o) => o.value);

  const btn = $("automodCreateBtn");
  btn.disabled = true;
  try {
    await apiFetch(`/api/discord/guilds/${encodeURIComponent(String(state.guildId))}/automod`, {
      method: "POST",
      body: JSON.stringify({
        name,
        trigger_type: type,
        trigger_metadata,
        actions,
        exempt_roles,
        exempt_channels,
        enabled: true,
      }),
    });
    notify(`AutoMod rule "${name}" created.`);
    pushRecent(`AutoMod rule created: ${name}`);
    $("automodForm").reset();
    $("automodType").value = String(type);
    updateAutomodFields();
    renderAutomod();
    await loadAutomod();
  } catch (err) {
    notify(err.message, true);
  } finally {
    btn.disabled = false;
    renderAutomod();
  }
});

$("automodList").addEventListener("change", async (e) => {
  const ruleId = e.target?.dataset?.automodToggle;
  if (!ruleId) return;
  if (!state.me?.authenticated) {
    e.target.checked = !e.target.checked;
    notify("Login with Discord to change settings.", true);
    return;
  }
  const enabled = e.target.checked;
  try {
    const updated = await apiFetch(
      `/api/discord/guilds/${encodeURIComponent(String(state.guildId))}/automod/${encodeURIComponent(ruleId)}`,
      { method: "PATCH", body: JSON.stringify({ enabled }) },
    );
    const rule = state.automod.find((r) => String(r.id) === String(ruleId));
    if (rule) rule.enabled = updated?.enabled ?? enabled;
    renderAutomod();
    pushRecent(`AutoMod rule ${enabled ? "enabled" : "disabled"}`);
    notify(`Rule ${enabled ? "enabled" : "disabled"}.`);
  } catch (err) {
    e.target.checked = !enabled;
    notify(err.message, true);
  }
});

$("automodList").addEventListener("click", async (e) => {
  const ruleId = e.target?.dataset?.automodDelete;
  if (!ruleId) return;
  if (!state.me?.authenticated) {
    notify("Login with Discord to change settings.", true);
    return;
  }
  if (!window.confirm("Delete this AutoMod rule?")) return;
  try {
    await apiFetch(
      `/api/discord/guilds/${encodeURIComponent(String(state.guildId))}/automod/${encodeURIComponent(ruleId)}`,
      { method: "DELETE" },
    );
    state.automod = state.automod.filter((r) => String(r.id) !== String(ruleId));
    renderAutomod();
    pushRecent("AutoMod rule deleted");
    notify("AutoMod rule deleted.");
  } catch (err) {
    notify(err.message, true);
  }
});

async function loadGuilds() {
  if (!state.me?.authenticated) {
    state.guilds = [];
    state.guildId = "";
    localStorage.removeItem("devbot_guild_id");
    guildSelect.innerHTML = `<option value="">Login with Discord to manage</option>`;
    guildSelect.disabled = true;
    state.roles = [];
    state.channels = [];
    state.settings = { auto_role_id: "", language: "en" };
    state.automod = [];
    Object.values(state.pickers).forEach((p) => p.render());
    renderSettings();
    fillAutomodForm();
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
      guildSelect.innerHTML = `<option value="">No servers found</option>`;
      guildSelect.disabled = true;
      state.roles = [];
      state.channels = [];
      state.settings = { auto_role_id: "", language: "en" };
      Object.values(state.pickers).forEach((p) => p.render());
      renderSettings();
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
    guildSelect.innerHTML = `<option value="">Could not load servers</option>`;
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
    state.commands.length === 0 ? state.commandsHint || "No commands loaded." : "No commands match your filter.";
  $("generalGrid").innerHTML = general.length ? general.map(makeCard).join("") : `<div class="empty-state">${escapeHtml(emptyText)}</div>`;
  $("modGrid").innerHTML = mod.length ? mod.map(makeCard).join("") : `<div class="empty-state">${escapeHtml(emptyText)}</div>`;
  $("countGeneral").textContent = String(allGeneral);
  $("countMod").textContent = String(allMod);

  const enabled = state.commands.filter((c) => c.enabled).length;
  $("statCommands").textContent = state.commands.length ? `${enabled} / ${state.commands.length}` : "—";
  $("statCommandsSub").textContent = state.commands.length ? `${state.commands.length - enabled} disabled` : "Not loaded";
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
    state.commands = await apiFetch("/api/commands");
    state.commandsHint = "";
    renderCommands();
  } catch (err) {
    state.commands = [];
    state.commandsHint = "Login with Discord to load commands.";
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
    const updated = await apiFetch(`/api/commands/${encodeURIComponent(name)}/reset`, { method: "POST" });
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
  const bot = status.bot || {};
  const panel = status.panel || {};
  const online = Boolean(bot.online);
  const dotClass = online ? "online" : "offline";

  $("liveDot").className = `status-dot ${dotClass}`;
  $("sidebarDot").className = `status-dot ${dotClass}`;
  $("liveText").textContent = online
    ? `Bot online · ${bot.username || ""}`
    : bot.error
      ? `Bot offline · ${bot.error}`
      : "Bot offline";
  $("sidebarStatusText").textContent = online ? "Bot is online" : "Bot is offline";

  $("statBotStatus").textContent = online ? "Online" : "Offline";
  $("statBotName").textContent = bot.username || "Not connected";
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
    $("liveText").textContent = "Panel unreachable";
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
  renderRecent();
  handleAuthRedirect();
  await loadMe();
  await loadStatus();
  await loadCommands();
  await loadGuilds();
  const wantDashboard = window.location.hash === "#dashboard" || new URLSearchParams(window.location.search).get("view") === "dashboard";
  if (state.me?.authenticated || wantDashboard) showView("app");
  else showView("landing");
})();
