function entry(category, description, adminOnly) {
  return {
    category,
    description,
    enabled: true,
    admin_only: adminOnly,
    aliases: [],
    enabled_roles: [],
    disabled_roles: [],
    enabled_channels: [],
    disabled_channels: [],
    auto_delete_bot_reply: false,
    auto_delete_command_message: false,
  };
}

export const DEFAULT_COMMANDS = {
  // General
  ping: entry("general", "Check bot response time", false),
  userinfo: entry("general", "Display user information", false),
  serverinfo: entry("general", "Display server information", false),
  userbanner: entry("general", "Display user profile banner", false),
  serverbanner: entry("general", "Display server banner", false),
  rank: entry("general", "Show a member's level and rank", false),
  leaderboard: entry("general", "Show the server XP leaderboard", false),
  // Moderation
  ban: entry("moderation", "Ban a member from the server", true),
  unban: entry("moderation", "Unban a user by Discord ID", true),
  timeout: entry("moderation", "Timeout a member for minutes", true),
  untimeout: entry("moderation", "Remove timeout from a member", true),
  kick: entry("moderation", "Kick a member from the server", true),
  warn: entry("moderation", "Warn a member and save to DB", true),
  warn_list: entry("moderation", "List warnings for a member", true),
  unwarn: entry("moderation", "Remove a warning by ID", true),
  clear: entry("moderation", "Delete messages from channel", true),
  hide: entry("moderation", "Hide a text channel", true),
  show: entry("moderation", "Show a text channel", true),
  lock: entry("moderation", "Lock a text channel", true),
  unlock: entry("moderation", "Unlock a text channel", true),
  voice_mute: entry("moderation", "Server mute/unmute in voice", true),
  voice_kick: entry("moderation", "Disconnect member from voice", true),
  // XP admin
  addxp: entry("moderation", "Add XP to a member", true),
  resetxp: entry("moderation", "Reset a member's XP and level", true),
};

export const CONFIG_KEYS = [
  "enabled",
  "admin_only",
  "aliases",
  "enabled_roles",
  "disabled_roles",
  "enabled_channels",
  "disabled_channels",
  "auto_delete_bot_reply",
  "auto_delete_command_message",
];
