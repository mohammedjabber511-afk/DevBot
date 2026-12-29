const state = {
  apiKey: localStorage.getItem("devbot_panel_key") || "",
  commands: [],
  guilds: [],
  guildId: localStorage.getItem("devbot_guild_id") || "",
  roles: [],
  channels: [],
  editingName: null,
  aliasesDraft: [],
  pickers: {},
};

const keyInput = document.getElementById("adminKey");
const guildSelect = document.getElementById("guildSelect");
keyInput.value = state.apiKey;

document.getElementById("saveKeyBtn").addEventListener("click", async () => {
  state.apiKey = keyInput.value.trim();
  localStorage.setItem("devbot_panel_key", state.apiKey);
  notify("Panel API Key saved locally.");
  await loadCommands();
  await loadGuilds();
});

function notify(msg, isError = false) {
  const toast = document.getElementById("statusToast");
  toast.textContent = msg;
  toast.classList.toggle("error", isError);
  toast.classList.remove("hidden");
  clearTimeout(notify._timer);
  notify._timer = setTimeout(() => toast.classList.add("hidden"), 4000);
}

async function apiFetch(url, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (state.apiKey) headers["X-Panel-Key"] = state.apiKey;

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || `Request failed (${res.status})`);
  }
  return data;
}

const meta = {
  "general-cmds": { title: "General Commands", subtitle: "Enable, disable, and configure general commands." },
  "mod-cmds": { title: "Mod Commands", subtitle: "Enable, disable, and configure moderation commands." },
};

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.tab;
    document.getElementById(`tab-${tab}`).classList.add("active");
    document.getElementById("pageTitle").textContent = meta[tab].title;
    document.getElementById("pageSubtitle").textContent = meta[tab].subtitle;
  });
});

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

function hexColor(num) {
  if (!num) return "#9ca3af";
  return `#${Number(num).toString(16).padStart(6, "0")}`;
}

function channelPrefix(type) {
  if (type === 2) return "🔊";
  if (type === 15) return "💬";
  return "#";
}

function createMultiPicker(containerId, placeholder, kind) {
  const root = document.getElementById(containerId);
  root.innerHTML = `
    <div class="picker-box">
      <div class="chips"></div>
      <input class="picker-search" placeholder="${placeholder}" />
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
      this.selected = new Set((ids || []).map((x) => String(x).trim()).filter(Boolean));
      this.render();
    },
    getSelected() {
      return Array.from(this.selected);
    },
    render() {
      const items = this.kind === "role" ? state.roles : state.channels;
      const byId = new Map(items.map((it) => [String(it.id), it]));

      chipsEl.innerHTML = Array.from(this.selected)
        .map((id) => {
          const item = byId.get(id);
          const label = item
            ? (this.kind === "role" ? `@${item.name}` : `${channelPrefix(item.type)} ${item.name}`)
            : String(id);
          return `
            <span class="chip">
              ${escapeHtml(label)}
              <button type="button" data-remove="${escapeHtml(id)}" aria-label="Remove">×</button>
            </span>
          `;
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
      const filtered = items.filter((it) => it.name.toLowerCase().includes(q));

      if (!filtered.length) {
        menu.innerHTML = `<div class="picker-empty">${state.guildId ? "No matches found" : "Select a server first"}</div>`;
      } else {
        menu.innerHTML = filtered
          .map((it) => {
            const id = String(it.id);
            const active = this.selected.has(id);
            const left =
              this.kind === "role"
                ? `<span class="role-dot" style="background:${hexColor(it.color)}"></span>@${escapeHtml(it.name)}`
                : `${channelPrefix(it.type)} ${escapeHtml(it.name)}`;
            return `
              <div class="picker-option ${active ? "selected" : ""}" data-id="${escapeHtml(id)}">
                <span>${left}</span>
                <span>${active ? "✓" : ""}</span>
              </div>
            `;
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
      if (p !== picker) {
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
    }, 120);
  });

  state.pickers[containerId] = picker;
  return picker;
}

createMultiPicker("pickerEnabledRoles", "Select roles...", "role");
createMultiPicker("pickerDisabledRoles", "Select roles...", "role");
createMultiPicker("pickerEnabledChannels", "Select channels...", "channel");
createMultiPicker("pickerDisabledChannels", "Select channels...", "channel");

async function loadGuildRolesAndChannels() {
  if (!state.guildId) {
    state.roles = [];
    state.channels = [];
    Object.values(state.pickers).forEach((p) => p.render());
    return;
  }
  try {
    const guildParam = encodeURIComponent(String(state.guildId));
    const [roles, channels] = await Promise.all([
      apiFetch(`/api/discord/guilds/${guildParam}/roles`),
      apiFetch(`/api/discord/guilds/${guildParam}/channels`),
    ]);
    state.roles = roles;
    state.channels = channels;
    Object.values(state.pickers).forEach((p) => p.render());
  } catch (err) {
    state.roles = [];
    state.channels = [];
    Object.values(state.pickers).forEach((p) => p.render());
    notify(`Server fetch failed: ${err.message}`, true);
  }
}

async function loadGuilds() {
  try {
    state.guilds = await apiFetch("/api/discord/guilds");
    if (!state.guilds.length) {
      state.guildId = "";
      localStorage.removeItem("devbot_guild_id");
      guildSelect.innerHTML = `<option value="">No servers found</option>`;
      state.roles = [];
      state.channels = [];
      return;
    }

    guildSelect.innerHTML = state.guilds
      .map((g) => `<option value="${escapeHtml(String(g.id))}">${escapeHtml(g.name)}</option>`)
      .join("");

    const exists = state.guilds.some((g) => String(g.id) === String(state.guildId));
    state.guildId = exists ? String(state.guildId) : String(state.guilds[0].id);
    guildSelect.value = state.guildId;
    localStorage.setItem("devbot_guild_id", state.guildId);
    await loadGuildRolesAndChannels();
  } catch (err) {
    notify(err.message, true);
  }
}

guildSelect.addEventListener("change", async () => {
  state.guildId = String(guildSelect.value || "");
  localStorage.setItem("devbot_guild_id", state.guildId);
  await loadGuildRolesAndChannels();
});

function renderCommands() {
  const generalGrid = document.getElementById("generalGrid");
  const modGrid = document.getElementById("modGrid");

  const makeCard = (cmd) => {
    const aliasesCount = (cmd.aliases || []).length;
    const enabledRolesCount = (cmd.enabled_roles || []).length;
    const disabledRolesCount = (cmd.disabled_roles || []).length;
    const enabledChansCount = (cmd.enabled_channels || []).length;
    const disabledChansCount = (cmd.disabled_channels || []).length;

    return `
      <div class="cmd-card">
        <div>
          <div class="cmd-title">/${escapeHtml(cmd.name)}</div>
          <div class="cmd-desc">${escapeHtml(cmd.description || "")}</div>
          <div class="cmd-meta">
            ${cmd.admin_only ? `<span class="badge admin">Admin Only</span>` : `<span class="badge">Members</span>`}
            ${aliasesCount ? `<span class="badge">${aliasesCount} Aliases</span>` : ""}
            ${enabledRolesCount ? `<span class="badge">+${enabledRolesCount} Roles</span>` : ""}
            ${disabledRolesCount ? `<span class="badge">-${disabledRolesCount} Roles</span>` : ""}
            ${enabledChansCount ? `<span class="badge">+${enabledChansCount} Channels</span>` : ""}
            ${disabledChansCount ? `<span class="badge">-${disabledChansCount} Channels</span>` : ""}
          </div>
        </div>
        <div class="cmd-controls">
          <label class="switch" title="Enable / Disable">
            <input type="checkbox" ${cmd.enabled ? "checked" : ""} onchange="toggleCommand('${cmd.name}', this.checked)" />
            <span class="slider"></span>
          </label>
          <button class="icon-btn" title="Configure" onclick="openEditModal('${cmd.name}')">✎</button>
        </div>
      </div>
    `;
  };

  generalGrid.innerHTML = state.commands.filter((c) => c.category === "general").map(makeCard).join("");
  modGrid.innerHTML = state.commands.filter((c) => c.category === "moderation").map(makeCard).join("");
}

async function loadCommands() {
  try {
    state.commands = await apiFetch("/api/commands");
    renderCommands();
  } catch (err) {
    notify(err.message, true);
  }
}

async function toggleCommand(name, enabled) {
  const cmd = state.commands.find((c) => c.name === name);
  if (!cmd) return;
  try {
    const updated = await apiFetch(`/api/commands/${encodeURIComponent(name)}`, {
      method: "PUT",
      body: JSON.stringify({
        enabled,
        admin_only: Boolean(cmd.admin_only),
        aliases: cmd.aliases || [],
        enabled_roles: (cmd.enabled_roles || []).map(String),
        disabled_roles: (cmd.disabled_roles || []).map(String),
        enabled_channels: (cmd.enabled_channels || []).map(String),
        disabled_channels: (cmd.disabled_channels || []).map(String),
        auto_delete_bot_reply: Boolean(cmd.auto_delete_bot_reply),
        auto_delete_command_message: Boolean(cmd.auto_delete_command_message),
      }),
    });
    Object.assign(cmd, updated);
    renderCommands();
    notify(`/${name} ${enabled ? "enabled" : "disabled"}`);
  } catch (err) {
    notify(err.message, true);
    loadCommands();
  }
}
window.toggleCommand = toggleCommand;

// Aliases Chips
function renderAliases() {
  const container = document.getElementById("aliasChips");
  container.innerHTML = state.aliasesDraft
    .map(
      (alias, idx) => `
      <span class="chip">
        ${escapeHtml(alias)}
        <button type="button" onclick="removeAlias(${idx})" aria-label="Remove">×</button>
      </span>
    `
    )
    .join("");
}

function removeAlias(idx) {
  state.aliasesDraft.splice(idx, 1);
  renderAliases();
}
window.removeAlias = removeAlias;

const aliasInput = document.getElementById("aliasInput");
aliasInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === ",") {
    e.preventDefault();
    const val = aliasInput.value.trim().replace(/^\/+/, "").toLowerCase();
    if (val && !state.aliasesDraft.includes(val)) {
      state.aliasesDraft.push(val);
      renderAliases();
    }
    aliasInput.value = "";
  }
});

// Modal
const editModal = document.getElementById("editModal");

async function openEditModal(name) {
  const cmd = state.commands.find((c) => c.name === name);
  if (!cmd) return;
  state.editingName = name;
  state.aliasesDraft = [...(cmd.aliases || [])];

  if (!state.roles.length && !state.channels.length && state.guildId) {
    await loadGuildRolesAndChannels();
  }

  document.getElementById("modalTitle").textContent = `Edit /${name}`;
  renderAliases();
  aliasInput.value = "";

  state.pickers.pickerEnabledRoles.setSelected(cmd.enabled_roles || []);
  state.pickers.pickerDisabledRoles.setSelected(cmd.disabled_roles || []);
  state.pickers.pickerEnabledChannels.setSelected(cmd.enabled_channels || []);
  state.pickers.pickerDisabledChannels.setSelected(cmd.disabled_channels || []);

  document.getElementById("modalAutoDeleteBot").checked = Boolean(cmd.auto_delete_bot_reply);
  document.getElementById("modalAutoDeleteCmd").checked = Boolean(cmd.auto_delete_command_message);
  document.getElementById("modalAdminOnly").checked = Boolean(cmd.admin_only);

  editModal.classList.remove("hidden");
}
window.openEditModal = openEditModal;

function closeModal() {
  editModal.classList.add("hidden");
  state.editingName = null;
}

document.getElementById("closeModalBtn").addEventListener("click", closeModal);
document.getElementById("cancelModalBtn").addEventListener("click", closeModal);
editModal.addEventListener("click", (e) => {
  if (e.target === editModal) closeModal();
});

document.getElementById("editCmdForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = state.editingName;
  const cmd = state.commands.find((c) => c.name === name);
  if (!cmd) return;

  const pendingAlias = aliasInput.value.trim().replace(/^\/+/, "").toLowerCase();
  const aliases = [...state.aliasesDraft];
  if (pendingAlias && !aliases.includes(pendingAlias)) {
    aliases.push(pendingAlias);
  }

  const payload = {
    enabled: Boolean(cmd.enabled),
    admin_only: document.getElementById("modalAdminOnly").checked,
    aliases,
    enabled_roles: state.pickers.pickerEnabledRoles.getSelected(),
    disabled_roles: state.pickers.pickerDisabledRoles.getSelected(),
    enabled_channels: state.pickers.pickerEnabledChannels.getSelected(),
    disabled_channels: state.pickers.pickerDisabledChannels.getSelected(),
    auto_delete_bot_reply: document.getElementById("modalAutoDeleteBot").checked,
    auto_delete_command_message: document.getElementById("modalAutoDeleteCmd").checked,
  };

  try {
    const updated = await apiFetch(`/api/commands/${encodeURIComponent(name)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    Object.assign(cmd, updated);
    renderCommands();
    closeModal();
    notify(`Saved settings for /${name}`);
  } catch (err) {
    notify(err.message, true);
  }
});

(async () => {
  await loadCommands();
  await loadGuilds();
})();