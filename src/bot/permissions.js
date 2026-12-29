/**
 * Check whether the bot user can moderate the target member.
 * Returns an error message or null when allowed.
 */
export function canModerateMember(interaction, target, { allowSelf = false } = {}) {
  const guild = interaction.guild;
  if (!guild) return "This command can only be used in a server.";

  const me = guild.members.me;
  if (!me) return "I could not resolve my own membership in this server.";

  if (target.id === me.id) return "I cannot moderate myself.";
  if (!allowSelf && target.id === interaction.user.id) return "You cannot moderate yourself.";

  const targetHighest = target.roles?.highest?.position ?? 0;
  const meHighest = me.roles?.highest?.position ?? 0;
  if (targetHighest >= meHighest) return "Target has an equal or higher role than me.";

  const invoker = interaction.member;
  if (invoker && invoker.id !== guild.ownerId) {
    const invokerHighest = invoker.roles?.highest?.position ?? 0;
    if (targetHighest >= invokerHighest) return "Target has an equal or higher role than you.";
  }
  return null;
}

export function canManageChannel(interaction, channel) {
  const guild = interaction.guild;
  if (!guild) return "This command can only be used in a server.";
  const me = guild.members.me;
  if (!me) return "I could not resolve my own membership in this server.";
  if (!channel.permissionsFor(me)?.has("ManageChannels")) {
    return "I need the Manage Channels permission to do that.";
  }
  return null;
}
