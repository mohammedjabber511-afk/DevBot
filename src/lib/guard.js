import { loadCommandConfig } from "./commandConfig.js";

/**
 * Pure access check shared by slash commands and prefix commands.
 * subject: { isAdmin: boolean, roleIds: string[], channelId: string | null }
 * returns { allowed: boolean, reason?: string }
 */
export function evaluateCommandAccess(cfg, subject) {
  if (!cfg) return { allowed: true };

  if (!cfg.enabled) {
    return { allowed: false, reason: "This command is currently disabled in the panel.", reasonKey: "guard.disabled" };
  }

  const isAdmin = Boolean(subject.isAdmin);

  if (cfg.admin_only && !isAdmin) {
    return { allowed: false, reason: "Administrator permission is required for this command.", reasonKey: "guard.adminOnly" };
  }

  const channelId = subject.channelId ? String(subject.channelId) : null;
  const disabledChannels = new Set(cfg.disabled_channels || []);
  if (channelId && disabledChannels.has(channelId) && !isAdmin) {
    return { allowed: false, reason: "This command is disabled in this channel.", reasonKey: "guard.channelDisabled" };
  }

  const enabledChannels = new Set(cfg.enabled_channels || []);
  if (enabledChannels.size > 0 && !(channelId && enabledChannels.has(channelId)) && !isAdmin) {
    return { allowed: false, reason: "This command is not allowed in this channel.", reasonKey: "guard.channelNotAllowed" };
  }

  if (!isAdmin) {
    const roleIds = new Set((subject.roleIds || []).map(String));
    const disabledRoles = new Set(cfg.disabled_roles || []);
    for (const roleId of roleIds) {
      if (disabledRoles.has(roleId)) {
        return { allowed: false, reason: "Your role is disabled from using this command.", reasonKey: "guard.roleDisabled" };
      }
    }

    const enabledRoles = new Set(cfg.enabled_roles || []);
    if (enabledRoles.size > 0) {
      let hasEnabled = false;
      for (const roleId of roleIds) {
        if (enabledRoles.has(roleId)) {
          hasEnabled = true;
          break;
        }
      }
      if (!hasEnabled) {
        return { allowed: false, reason: "You do not have an enabled role for this command.", reasonKey: "guard.roleMissing" };
      }
    }
  }

  return { allowed: true };
}

export function getCommandConfig(commandName, guildId = "") {
  const all = loadCommandConfig(guildId);
  return all[commandName] || null;
}

function collectRoleIds(member) {
  const roleIds = [];
  const roles = member?.roles;
  if (roles?.cache) {
    for (const role of roles.cache.values()) roleIds.push(String(role.id));
  } else if (Array.isArray(roles)) {
    for (const id of roles) roleIds.push(String(id));
  }
  return roleIds;
}

export function checkCommandAccess(commandName, member, channelId, { isAdmin, guildId } = {}) {
  const resolvedGuildId = String(guildId || member?.guild?.id || member?.guildId || "");
  const cfg = getCommandConfig(commandName, resolvedGuildId);
  if (!cfg) return { allowed: true, config: null };
  const admin = isAdmin === true || Boolean(member?.permissions?.has?.("Administrator"));
  const result = evaluateCommandAccess(cfg, {
    isAdmin: admin,
    roleIds: collectRoleIds(member),
    channelId: channelId ? String(channelId) : null,
  });
  return { ...result, config: cfg };
}
