import { t } from "../lib/i18n.js";

/**
 * Check whether the bot user can moderate the target member.
 * Returns an error message or null when allowed.
 * `lang` selects the message language (en, ar, de).
 */
export function canModerateMember(interaction, target, { allowSelf = false, lang = "en" } = {}) {
  const guild = interaction.guild;
  if (!guild) return t(lang, "common.onlyInServer");

  const me = guild.members.me;
  if (!me) return t(lang, "perm.noMe");

  if (target.id === me.id) return t(lang, "perm.selfBot");
  if (!allowSelf && target.id === interaction.user.id) return t(lang, "perm.selfUser");

  const targetHighest = target.roles?.highest?.position ?? 0;
  const meHighest = me.roles?.highest?.position ?? 0;
  if (targetHighest >= meHighest) return t(lang, "perm.targetHigherThanMe");

  const invoker = interaction.member;
  if (invoker && invoker.id !== guild.ownerId) {
    const invokerHighest = invoker.roles?.highest?.position ?? 0;
    if (targetHighest >= invokerHighest) return t(lang, "perm.targetHigherThanYou");
  }
  return null;
}

export function canManageChannel(interaction, channel, { lang = "en" } = {}) {
  const guild = interaction.guild;
  if (!guild) return t(lang, "common.onlyInServer");
  const me = guild.members.me;
  if (!me) return t(lang, "perm.noMe");
  if (!channel.permissionsFor(me)?.has("ManageChannels")) {
    return t(lang, "perm.needManageChannels");
  }
  return null;
}
