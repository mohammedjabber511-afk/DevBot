import crypto from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Events,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { logger } from "../lib/logger.js";
import {
  APPLICATION_LIMITS,
  DEFAULT_QUESTION_MAX_LENGTH,
  QUESTIONS_PER_MODAL,
  findApplication,
  loadApplicationConfig,
  normalizeApplicationRecord,
  saveApplicationConfig,
} from "../lib/applicationConfig.js";
import { buildQuestionSteps, buildReviewPayloads, renderDecisionMessage } from "../lib/applicationPanel.js";

// Staff applications: a panel button starts a multi-step modal form (5 questions
// per modal, Discord's limit). Answers are saved and posted to the review channel,
// where authorized staff accept or reject. Decisions apply roles and send a DM.

const EPHEMERAL = MessageFlags.Ephemeral;
const DRAFT_TTL_MS = 30 * 60_000;
const DRAFT_MAX = 2000;
const drafts = new Map();

function trim(text, max) {
  const s = String(text ?? "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

async function ephemeral(interaction, content) {
  const payload = { content, flags: EPHEMERAL };
  try {
    if (interaction.deferred && !interaction.replied) return await interaction.editReply({ content });
    if (interaction.replied) return interaction.followUp(payload);
    return await interaction.reply(payload);
  } catch (err) {
    logger.warn("Could not send application reply:", err.message);
    return null;
  }
}

async function resolveChannel(guild, channelId) {
  if (!channelId) return null;
  try {
    const cached = guild.channels?.cache?.get?.(channelId);
    if (cached) return cached;
    if (typeof guild.channels?.fetch === "function") return guild.channels.fetch(channelId);
  } catch {
    // fall through to null
  }
  return null;
}

function pruneDrafts(now = Date.now()) {
  for (const [token, draft] of drafts) {
    if (now - draft.createdAt > DRAFT_TTL_MS) drafts.delete(token);
  }
  while (drafts.size > DRAFT_MAX) {
    const oldest = drafts.keys().next().value;
    if (oldest === undefined) break;
    drafts.delete(oldest);
  }
}

function memberHasRole(member, roleId) {
  const roles = member?.roles;
  if (!roles) return false;
  if (Array.isArray(roles)) return roles.includes(roleId);
  try {
    return Boolean(roles.cache?.has?.(roleId));
  } catch {
    return false;
  }
}

// The server owner, an Administrator, or a member with one of the saved reviewer roles.
export function canReviewApplication(settings, member, guild, memberPermissions = null) {
  if (!member) return false;
  if (guild && member.id === guild.ownerId) return true;
  try {
    if (memberPermissions?.has?.(PermissionFlagsBits.Administrator)) return true;
    if (member.permissions?.has?.(PermissionFlagsBits.Administrator)) return true;
  } catch {
    // ignore permission check errors
  }
  const ids = Array.isArray(settings?.reviewer_roles) ? settings.reviewer_roles : [];
  return ids.some((id) => memberHasRole(member, id));
}

// Checks the roles for a decision before anything changes. Returns human-readable
// problems for deleted roles, @everyone, and roles at or above the bot's top role.
export async function checkDecisionRoles(settings, decision, guild) {
  const ids = (decision === "accept" ? settings?.accept_roles : settings?.reject_roles) || [];
  const list = Array.isArray(ids) ? ids : [];
  const problems = [];
  if (!list.length) return { ids: [], problems };
  const me = guild?.members?.me || null;
  const canManage = Boolean(me?.permissions?.has?.(PermissionFlagsBits.ManageRoles));
  if (!me || !canManage) {
    return { ids: list, problems: ["I need the Manage Roles permission to apply roles."] };
  }
  const botTop = me.roles?.highest?.position ?? 0;
  for (const id of list) {
    let role = null;
    try {
      role = guild.roles?.cache?.get?.(id) || null;
      if (!role && typeof guild.roles?.fetch === "function") role = await guild.roles.fetch(id).catch(() => null);
    } catch {
      role = null;
    }
    if (!role) {
      problems.push(`Role ${id} was deleted or no longer exists.`);
      continue;
    }
    if (role.id === guild.id) {
      problems.push("@everyone cannot be assigned as a staff role.");
      continue;
    }
    if ((role.position ?? 0) >= botTop) {
      problems.push(`@${role.name} is above or equal to my highest role.`);
    }
  }
  return { ids: list, problems };
}

// Applies a decision: roles first, then saves status/reviewer, then sends the DM.
// A failed DM is saved and reported, but never cancels the decision. A role failure
// stops the decision so the dashboard never claims roles were applied when they were not.
export async function applyApplicationDecision({
  guild,
  cfg,
  applicationId,
  decision,
  reviewer,
  now = new Date(),
  saveConfig,
  sendDm,
} = {}) {
  const kind = decision === "accept" ? "accept" : decision === "reject" ? "reject" : "";
  if (!kind) return { ok: false, error: "Unknown decision." };
  const status = kind === "accept" ? "accepted" : "rejected";
  const application = findApplication(cfg, applicationId);
  if (!application) return { ok: false, error: "Application not found." };
  if (application.status !== "pending") return { ok: false, error: `This application was already ${application.status}.` };

  const roleCheck = await checkDecisionRoles(cfg.settings, kind, guild);
  if (roleCheck.problems.length) {
    return { ok: false, error: `Could not apply roles: ${roleCheck.problems.join(" ")}`, roleProblems: roleCheck.problems };
  }

  let member = null;
  try {
    member = guild.members?.cache?.get?.(application.user_id) || null;
    if (!member && typeof guild.members?.fetch === "function") {
      member = await guild.members.fetch(application.user_id).catch(() => null);
    }
  } catch {
    member = null;
  }
  if (roleCheck.ids.length && !member) {
    return { ok: false, error: "The applicant is no longer in this server, so roles could not be applied." };
  }

  if (roleCheck.ids.length) {
    try {
      await member.roles.add(roleCheck.ids, `Staff application ${status} by ${reviewer?.tag || reviewer?.id || "staff"}`);
    } catch (err) {
      return { ok: false, error: `Could not apply roles: ${err?.message || "Discord rejected the role change."}` };
    }
  }

  application.status = status;
  application.reviewer_id = String(reviewer?.id || "");
  application.reviewer_tag = String(reviewer?.tag || reviewer?.username || "");
  application.decided_at = now.toISOString();
  application.roles_applied = roleCheck.ids.slice();
  application.role_error = "";

  const template = kind === "accept" ? cfg.settings.accept_message : cfg.settings.reject_message;
  const content = renderDecisionMessage(template, {
    user: member?.user || guild.client?.user || null,
    guild,
    decision: status,
    reviewer,
  });

  let dmStatus = "failed";
  let dmError = "";
  try {
    let target = member?.user || null;
    if (!target && typeof guild.client?.users?.fetch === "function") {
      target = await guild.client.users.fetch(application.user_id).catch(() => null);
    }
    if (typeof sendDm === "function") {
      await sendDm(target, content);
    } else if (target && typeof target.send === "function") {
      await target.send({ content });
    } else {
      throw new Error("The applicant could not be reached.");
    }
    dmStatus = "sent";
  } catch (err) {
    dmError = err?.message || "Direct messages are closed.";
  }
  application.dm_status = dmStatus;
  application.dm_error = dmError;

  if (typeof saveConfig === "function") {
    try {
      await saveConfig(cfg);
    } catch (err) {
      return {
        ok: false,
        error: `Roles were applied, but the decision could not be saved: ${err?.message || "save failed"}.`,
        rolesApplied: roleCheck.ids.length,
      };
    }
  }

  return {
    ok: true,
    application,
    status,
    dmStatus,
    dmError,
    roleCount: roleCheck.ids.length,
    rolesApplied: roleCheck.ids.slice(),
  };
}

// Builds the review message payloads and posts them to the review channel.
// The application is saved even if the review channel is missing, so no data is lost.
export async function submitApplication({ guild, cfg, userId, username, answers, saveConfig, now = new Date() } = {}) {
  const answerMap = answers && typeof answers === "object" ? answers : {};
  const snapshot = [];
  for (const q of cfg.questions || []) {
    const value = String(answerMap[q.id] ?? "").replace(/\r\n/g, "\n").trim();
    if (!value) continue;
    snapshot.push({ question_id: q.id, label: q.label, answer: value });
  }
  const application = normalizeApplicationRecord({
    user_id: userId,
    username,
    answers: snapshot,
    status: "pending",
    created_at: now.toISOString(),
  });
  if (!cfg.applications) cfg.applications = [];
  cfg.applications.push(application);
  const save = typeof saveConfig === "function" ? saveConfig : async () => {};
  await save(cfg);

  let posted = false;
  let postError = "";
  try {
    const channel = await resolveChannel(guild, cfg.settings.review_channel_id);
    if (!channel || typeof channel.send !== "function") {
      throw new Error("The review channel was not found.");
    }
    const payloads = buildReviewPayloads(application, guild?.name || "");
    const ids = [];
    for (const payload of payloads) {
      const sent = await channel.send(payload);
      const id = String(sent?.id || "");
      if (/^\d{1,25}$/.test(id)) ids.push(id);
    }
    application.review_message_ids = ids;
    posted = ids.length > 0;
    if (posted) await save(cfg);
  } catch (err) {
    postError = err?.message || "Could not post to the review channel.";
    logger.warn(`Application ${application.id} could not be posted in guild ${guild?.id}:`, postError);
  }
  return { ok: true, application, posted, postError };
}

async function refreshReviewMessages(guild, application, cfg) {
  const ids = application.review_message_ids || [];
  if (!ids.length) return;
  let channel = null;
  try {
    channel = await resolveChannel(guild, cfg.settings.review_channel_id);
  } catch {
    channel = null;
  }
  if (!channel) return;
  const payloads = buildReviewPayloads(application, guild?.name || "");
  for (let i = 0; i < ids.length; i += 1) {
    const payload = payloads[i];
    if (!payload) continue;
    try {
      const message = await channel.messages.fetch(ids[i]);
      await message.edit(payload);
    } catch (err) {
      logger.warn(`Could not update review message ${ids[i]}:`, err?.message || err);
    }
  }
}

// Each question sets its own character limit (1 to 4000). Answers longer than
// 400 characters open in a paragraph box so they get room to type.
function questionMaxLength(q) {
  const n = Number(q?.max_length);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_QUESTION_MAX_LENGTH;
  return Math.min(Math.round(n), APPLICATION_LIMITS.max_length);
}

function modalForStep(draft, cfg) {
  const steps = buildQuestionSteps(cfg.questions);
  const step = steps[draft.step] || [];
  const modal = new ModalBuilder()
    .setCustomId(`app:step:${draft.token}:${draft.step}`)
    .setTitle(trim(`Application ${draft.step + 1}/${steps.length}`, 45));
  for (const q of step) {
    const max = questionMaxLength(q);
    const input = new TextInputBuilder()
      .setCustomId(`q:${q.id}`)
      .setLabel(trim(q.label, 45))
      .setStyle(max > 400 ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(Boolean(q.required))
      .setMaxLength(max);
    if (q.help) input.setPlaceholder(trim(q.help, 100));
    const prev = draft.answers[q.id];
    if (prev) input.setValue(String(prev).slice(0, max));
    modal.addComponents(new ActionRowBuilder().addComponents(input));
  }
  return modal;
}

async function startApplication(interaction) {
  const guild = interaction.guild;
  const cfg = loadApplicationConfig(guild.id);
  if (!cfg.questions.length) {
    return ephemeral(interaction, "No application questions are set up yet. Ask an admin to add questions in the dashboard.");
  }
  pruneDrafts();
  const token = crypto.randomBytes(5).toString("hex");
  const draft = {
    token,
    guildId: guild.id,
    userId: interaction.user.id,
    step: 0,
    answers: {},
    createdAt: Date.now(),
  };
  drafts.set(token, draft);
  try {
    await interaction.showModal(modalForStep(draft, cfg));
  } catch (err) {
    drafts.delete(token);
    logger.warn("Could not open application modal:", err.message);
    return ephemeral(interaction, "Could not open the application form. Try again.");
  }
}

async function continueApplication(interaction, token) {
  const draft = drafts.get(token);
  const now = Date.now();
  if (!draft || draft.userId !== interaction.user.id || now - draft.createdAt > DRAFT_TTL_MS) {
    if (draft) drafts.delete(token);
    return ephemeral(interaction, "This application session expired. Press the panel button to start again.");
  }
  const cfg = loadApplicationConfig(interaction.guild.id);
  const steps = buildQuestionSteps(cfg.questions);
  if (draft.step >= steps.length) {
    drafts.delete(token);
    return ephemeral(interaction, "This application session expired. Press the panel button to start again.");
  }
  draft.createdAt = now;
  try {
    await interaction.showModal(modalForStep(draft, cfg));
  } catch (err) {
    logger.warn("Could not open application modal:", err.message);
    return ephemeral(interaction, "Could not open the application form. Try again.");
  }
}

async function handleStepSubmit(interaction, parts) {
  const token = parts[0] || "";
  const stepIndex = Number.parseInt(parts[1], 10);
  const draft = drafts.get(token);
  const now = Date.now();
  if (!draft || draft.userId !== interaction.user.id || now - draft.createdAt > DRAFT_TTL_MS) {
    if (draft) drafts.delete(token);
    return ephemeral(interaction, "This application session expired. Press the panel button to start again.");
  }
  const cfg = loadApplicationConfig(interaction.guild.id);
  const steps = buildQuestionSteps(cfg.questions);
  const step = steps[stepIndex];
  if (!step || draft.step !== stepIndex) {
    return ephemeral(interaction, "This application session expired. Press the panel button to start again.");
  }

  const missing = [];
  const tooLong = [];
  for (const q of step) {
    let value = "";
    try {
      value = String(interaction.fields.getTextInputValue(`q:${q.id}`) ?? "").replace(/\r\n/g, "\n").trim();
    } catch {
      value = "";
    }
    const max = questionMaxLength(q);
    if (value.length > max) tooLong.push(q.label);
    if (q.required && !value) missing.push(q.label);
    if (value) draft.answers[q.id] = value.slice(0, max);
    else delete draft.answers[q.id];
  }

  if (missing.length || tooLong.length) {
    const lines = [];
    if (missing.length) lines.push(`These questions are required: ${missing.map((l) => `"${l}"`).join(", ")}`);
    if (tooLong.length) lines.push(`These answers are too long: ${tooLong.map((l) => `"${l}"`).join(", ")}`);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`app:continue:${token}`).setLabel("Try again").setStyle(ButtonStyle.Primary),
    );
    draft.createdAt = now;
    try {
      return await interaction.reply({ content: `⚠️ ${lines.join("\n")}`, components: [row], flags: EPHEMERAL });
    } catch (err) {
      logger.warn("Could not send application retry reply:", err.message);
      return null;
    }
  }

  if (stepIndex < steps.length - 1) {
    draft.step = stepIndex + 1;
    draft.createdAt = now;
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`app:continue:${token}`).setLabel("Continue").setStyle(ButtonStyle.Primary),
    );
    try {
      return await interaction.reply({
        content: `✅ Part ${stepIndex + 1} of ${steps.length} saved. Press Continue to answer the rest.`,
        components: [row],
        flags: EPHEMERAL,
      });
    } catch (err) {
      logger.warn("Could not send application continue reply:", err.message);
      return null;
    }
  }

  try {
    await interaction.deferReply({ flags: EPHEMERAL });
  } catch (err) {
    logger.warn("Could not defer application reply:", err.message);
  }
  try {
    const result = await submitApplication({
      guild: interaction.guild,
      cfg,
      userId: interaction.user.id,
      username: interaction.user.username || interaction.user.tag || interaction.user.id,
      answers: draft.answers,
      saveConfig: async (next) => saveApplicationConfig(interaction.guild.id, next),
    });
    drafts.delete(token);
    const content = result.posted
      ? "✅ Your application was submitted. Staff will review it and send you a direct message with the result."
      : "✅ Your application was saved. The review channel is not set up yet, so staff will see it in the dashboard.";
    return await interaction.editReply({ content }).catch(() => null);
  } catch (err) {
    logger.error("Submitting application failed:", err);
    return interaction
      .editReply({ content: "❌ Could not submit your application. Try again in a moment." })
      .catch(() => null);
  }
}

async function handleReview(interaction, appId, decision) {
  const guild = interaction.guild;
  const cfg = loadApplicationConfig(guild.id);
  const application = findApplication(cfg, appId);
  if (!application) return ephemeral(interaction, "Application not found.");
  if (!canReviewApplication(cfg.settings, interaction.member, guild, interaction.memberPermissions)) {
    return ephemeral(interaction, "You do not have permission to review applications.");
  }
  if (application.status !== "pending") {
    return ephemeral(interaction, `This application was already ${application.status}.`);
  }
  if (decision !== "accept" && decision !== "reject") return ephemeral(interaction, "Unknown decision.");

  try {
    await interaction.deferReply({ flags: EPHEMERAL });
  } catch (err) {
    logger.warn("Could not defer review reply:", err.message);
  }
  const result = await applyApplicationDecision({
    guild,
    cfg,
    applicationId: appId,
    decision,
    reviewer: interaction.user,
    saveConfig: async (next) => saveApplicationConfig(guild.id, next),
  });
  if (!result.ok) {
    return interaction.editReply({ content: `❌ ${result.error}` }).catch(() => null);
  }
  await refreshReviewMessages(guild, result.application, cfg);

  const lines = [];
  const label = result.status === "accepted" ? "accepted" : "rejected";
  lines.push(`✅ Application ${label}.`);
  if (result.roleCount) lines.push(`Roles applied: ${result.roleCount}.`);
  else lines.push("No roles are set for this decision.");
  if (result.dmStatus === "failed") {
    lines.push(`⚠️ The decision was saved, but the direct message failed: ${result.dmError || "Direct messages are closed."}`);
  } else {
    lines.push("✉️ The applicant received a direct message.");
  }
  return interaction.editReply({ content: lines.join("\n") }).catch(() => null);
}

export async function handleApplicationInteraction(interaction) {
  const customId = String(interaction.customId || "");
  if (!customId.startsWith("app:")) return false;
  if (!interaction.guild) {
    await ephemeral(interaction, "Applications work only inside a server.");
    return true;
  }
  if (interaction.isButton()) {
    if (customId === "app:start") {
      await startApplication(interaction);
      return true;
    }
    if (customId.startsWith("app:continue:")) {
      await continueApplication(interaction, customId.slice("app:continue:".length));
      return true;
    }
    if (customId.startsWith("app:review:")) {
      const parts = customId.slice("app:review:".length).split(":");
      await handleReview(interaction, parts[0] || "", parts[1] || "");
      return true;
    }
    return true;
  }
  if (interaction.isModalSubmit() && customId.startsWith("app:step:")) {
    await handleStepSubmit(interaction, customId.slice("app:step:".length).split(":"));
    return true;
  }
  return true;
}

export function resetApplicationDrafts() {
  drafts.clear();
}

export function attachApplications(client) {
  client.on(Events.InteractionCreate, (interaction) => {
    handleApplicationInteraction(interaction).catch((err) => logger.warn("Application interaction failed:", err?.message || err));
  });
}
