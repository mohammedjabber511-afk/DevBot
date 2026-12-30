// Builds the Discord message payload for the public ticket panel. Free and simple:
// a text or embed message with buttons for "button" categories and one select menu for "select" categories.

const BUTTON_STYLE = { primary: 1, secondary: 2, success: 3, danger: 4 };

export const MAX_PANEL_BUTTONS = 5;
export const MAX_PANEL_SELECT_OPTIONS = 25;

function trim(text, max) {
  const s = String(text ?? "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function emojiObject(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return undefined;
  const custom = /^<(a?):([\w~]+):(\d{1,25})>$/.exec(s);
  if (custom) return { name: custom[2], id: custom[3], animated: custom[1] === "a" };
  const idOnly = /^(\d{1,25})$/.exec(s);
  if (idOnly) return undefined;
  if (s.length <= 16 && !/\s/.test(s)) return { name: s };
  return undefined;
}

export function panelCategories(config, categoryIds) {
  const ids = (Array.isArray(categoryIds) ? categoryIds : config.settings.panel.category_ids || []).map(String);
  const out = [];
  for (const id of ids) {
    const cat = config.categories.find((c) => c.id === id);
    if (cat && !out.includes(cat)) out.push(cat);
  }
  return out;
}

// Returns the selected categories, the message payload, and whether an embed is used.
export function buildPanelPayload(config, categoryIds, { message, useEmbed, color } = {}) {
  const cats = panelCategories(config, categoryIds);
  const buttonCats = cats.filter((c) => c.display_type === "button").slice(0, MAX_PANEL_BUTTONS);
  const selectCats = cats.filter((c) => c.display_type === "select").slice(0, MAX_PANEL_SELECT_OPTIONS);

  const components = [];
  if (buttonCats.length) {
    components.push({
      type: 1,
      components: buttonCats.map((c) => {
        const button = {
          type: 2,
          style: BUTTON_STYLE.primary,
          label: trim(c.name, 80),
          custom_id: `ticket:open:${c.id}`,
        };
        const emoji = emojiObject(c.emoji);
        if (emoji) button.emoji = emoji;
        return button;
      }),
    });
  }
  if (selectCats.length) {
    components.push({
      type: 1,
      components: [
        {
          type: 3,
          custom_id: "ticket:select",
          placeholder: "Choose a ticket category",
          min_values: 1,
          max_values: 1,
          options: selectCats.map((c) => {
            const option = { label: trim(c.name, 100), value: c.id };
            if (c.description) option.description = trim(c.description, 100);
            const emoji = emojiObject(c.emoji);
            if (emoji) option.emoji = emoji;
            return option;
          }),
        },
      ],
    });
  }

  const text = trim(
    message !== undefined ? message : config.settings.panel_message,
    2000,
  ) || "Open a ticket below.";
  // Embed is used only when embedding is on and at least one shown category has its embed enabled.
  const embedCats = cats.filter((c) => c.embed_enabled);
  const wantEmbed = (useEmbed === undefined ? config.settings.use_embed : Boolean(useEmbed)) && embedCats.length > 0;
  const hex = (color !== undefined ? color : embedCats[0]?.embed_color || config.settings.panel_color || "#5865f2");
  let intColor = Number.parseInt(String(hex).replace("#", ""), 16);
  if (!Number.isFinite(intColor)) intColor = 0x5865f2;

  const payload = { components, allowed_mentions: { parse: [] } };
  if (wantEmbed) {
    payload.embeds = [
      {
        title: "Open a Ticket",
        description: text,
        color: intColor,
        footer: { text: "DevBot Tickets" },
      },
    ];
  } else {
    payload.content = text;
  }
  return { cats, payload, useEmbed: wantEmbed, color: `#${intColor.toString(16).padStart(6, "0")}` };
}

// Minimal description of the posted panel for the dashboard.
export function panelSummary(config, guildId) {
  const cats = panelCategories(config);
  return {
    posted: Boolean(config.settings.panel.channel_id && config.settings.panel.message_id),
    channelId: config.settings.panel.channel_id,
    messageId: config.settings.panel.message_id,
    hint: guildId ? `https://discord.com/channels/${guildId}/${config.settings.panel.channel_id}/${config.settings.panel.message_id}` : null,
    included: cats.map((c) => c.id),
  };
}
