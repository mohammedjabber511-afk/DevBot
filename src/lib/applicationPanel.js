// Builds Discord payloads for staff applications: the public panel, the review
// messages and the decision direct message. Plain objects keep the same shapes
// the REST API and discord.js accept.

import { APPLICATION_LIMITS, QUESTIONS_PER_MODAL, DEFAULT_PANEL_COLOR } from "./applicationConfig.js";

const BUTTON_STYLE = { primary: 1, secondary: 2, success: 3, danger: 4 };

function trim(text, max) {
  const s = String(text ?? "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function colorInt(hex, fallback = 0x5865f2) {
  const n = Number.parseInt(String(hex || "").replace("#", ""), 16);
  return Number.isFinite(n) ? n : fallback;
}

// Discord shows at most 5 text inputs per modal. Questions are split into steps
// in their saved order, so any number of questions can be answered in a row.
export function buildQuestionSteps(questions) {
  const list = Array.isArray(questions) ? questions : [];
  const steps = [];
  for (let i = 0; i < list.length; i += QUESTIONS_PER_MODAL) {
    steps.push(list.slice(i, i + QUESTIONS_PER_MODAL));
  }
  return steps;
}

export function buildPanelPayload(settings, guildId) {
  const panel = settings || {};
  const color = panel.panel_color || DEFAULT_PANEL_COLOR;
  const payload = {
    embeds: [
      {
        title: trim(panel.panel_title || "Staff Applications", APPLICATION_LIMITS.panel_title),
        description: trim(panel.panel_description || "", 2000),
        color: colorInt(color),
        footer: { text: "DevBot Applications" },
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: BUTTON_STYLE.primary,
            label: trim(panel.button_label || "Apply now", APPLICATION_LIMITS.button_label),
            custom_id: "app:start",
          },
        ],
      },
    ],
    allowed_mentions: { parse: [] },
  };
  return { payload, color: `#${colorInt(color).toString(16).padStart(6, "0")}`, guildId: guildId || null };
}

export function panelSummary(settings, guildId) {
  const s = settings || {};
  const posted = Boolean(s.panel_channel_id && s.panel_message_id);
  return {
    posted,
    channelId: s.panel_channel_id || "",
    messageId: s.panel_message_id || "",
    hint: guildId && posted ? `https://discord.com/channels/${guildId}/${s.panel_channel_id}/${s.panel_message_id}` : null,
  };
}

// Replaces the variables allowed in decision direct messages.
export function renderDecisionMessage(template, { user, guild, decision, reviewer } = {}) {
  const username = String(user?.username || user?.tag || "Member");
  const displayName = String(user?.globalName || user?.displayName || username);
  const serverName = String(guild?.name || "Server");
  const label = decision === "accepted" || decision === "accept" ? "accepted" : "rejected";
  return String(template || "")
    .replaceAll("{user}", displayName)
    .replaceAll("{username}", username)
    .replaceAll("{server}", serverName)
    .replaceAll("{decision}", label)
    .replaceAll("{application}", "Staff")
    .replaceAll("{reviewer}", String(reviewer?.tag || reviewer?.username || "Staff"))
    .slice(0, 2000);
}

function statusLabel(status) {
  if (status === "accepted") return "✅ Accepted";
  if (status === "rejected") return "❌ Rejected";
  return "🕒 Pending review";
}

function headerEmbed(application, guildName) {
  const fields = [
    { name: "👤 Applicant", value: `<@${application.user_id}> (${trim(application.username, 60)})`, inline: false },
    { name: "🕒 Submitted", value: `<t:${Math.floor(Date.parse(application.created_at) / 1000)}:F>`, inline: true },
    { name: "📌 Status", value: statusLabel(application.status), inline: true },
  ];
  if (application.status !== "pending") {
    const reviewer = application.reviewer_id
      ? `<@${application.reviewer_id}> (${trim(application.reviewer_tag || application.reviewer_id, 60)})`
      : "Unknown";
    fields.push({ name: "🛡️ Reviewed by", value: reviewer, inline: false });
    if (application.decided_at) {
      fields.push({ name: "🕒 Decided", value: `<t:${Math.floor(Date.parse(application.decided_at) / 1000)}:F>`, inline: true });
    }
    if (application.role_error) {
      fields.push({ name: "⚠️ Role error", value: trim(application.role_error, 1024), inline: false });
    }
    if (application.dm_status === "failed") {
      fields.push({
        name: "⚠️ Direct message failed",
        value: trim(application.dm_error || "The member has direct messages closed.", 1024),
        inline: false,
      });
    } else if (application.dm_status === "sent") {
      fields.push({ name: "✉️ Direct message", value: "Sent to the applicant.", inline: true });
    }
  }
  return {
    title: "📋 Staff Application",
    description: guildName ? `New application in **${trim(guildName, 100)}**.` : "New staff application.",
    color: application.status === "accepted" ? 0x22c55e : application.status === "rejected" ? 0xef4444 : 0x5865f2,
    fields,
    footer: { text: `DevBot Applications • ${application.id}` },
    timestamp: new Date(application.created_at || Date.now()).toISOString(),
  };
}

function answerEmbeds(application) {
  const answers = Array.isArray(application.answers) ? application.answers : [];
  if (!answers.length) return [];
  const embeds = [];
  let fields = [];
  let chars = 0;
  const flush = () => {
    if (!fields.length) return;
    embeds.push({
      title: embeds.length ? "Answers (continued)" : "Answers",
      color: 0x334155,
      fields,
    });
    fields = [];
    chars = 0;
  };
  for (const item of answers) {
    // Long answers are split into several fields so no text is cut at Discord's
    // 1024-character field limit. The full question text stays in the field name.
    const name = trim(item.label || "Question", 256);
    const texts = [];
    const answer = String(item.answer || "—");
    for (let i = 0; i < answer.length; i += 1000) texts.push(answer.slice(i, i + 1000));
    if (!texts.length) texts.push("—");
    texts.forEach((text, index) => {
      const partName = texts.length > 1 ? trim(`${name} (${index + 1}/${texts.length})`, 256) : name;
      const value = text || "—";
      if (fields.length >= 25 || chars + partName.length + value.length > 5200) flush();
      fields.push({ name: partName, value, inline: false });
      chars += partName.length + value.length;
    });
  }
  flush();
  return embeds;
}

// Returns one or more messages. Every message has at most 10 embeds (Discord's
// limit) and the review buttons sit on the first message only.
export function buildReviewPayloads(application, guildName = "") {
  const allEmbeds = [headerEmbed(application, guildName), ...answerEmbeds(application)];
  const messages = [];
  for (let i = 0; i < allEmbeds.length; i += 10) {
    const embeds = allEmbeds.slice(i, i + 10);
    const payload = { embeds, allowedMentions: { parse: [] } };
    if (i === 0) {
      const decided = application.status !== "pending";
      payload.components = [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: BUTTON_STYLE.success,
              label: decided && application.status === "accepted" ? "Accepted" : "Accept",
              custom_id: `app:review:${application.id}:accept`,
              disabled: decided,
            },
            {
              type: 2,
              style: BUTTON_STYLE.danger,
              label: decided && application.status === "rejected" ? "Rejected" : "Reject",
              custom_id: `app:review:${application.id}:reject`,
              disabled: decided,
            },
          ],
        },
      ];
    }
    messages.push(payload);
  }
  if (!messages.length) {
    messages.push({
      embeds: [headerEmbed(application, guildName)],
      components: [],
      allowedMentions: { parse: [] },
    });
  }
  return messages;
}
