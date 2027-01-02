<p align="center">
  <img src="src/public/logo.png" alt="DevBot logo" width="140" />
</p>

<h1 align="center">DevBot</h1>

<p align="center">
  A Discord server management bot with a full web control panel, written in <b>Node.js (JavaScript)</b>.
</p>

<p align="center">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-%3E%3D18-3c873a?style=flat-square&logo=node.js&logoColor=white" />
  <img alt="discord.js" src="https://img.shields.io/badge/discord.js-v14-5865F2?style=flat-square&logo=discord&logoColor=white" />
  <img alt="Express" src="https://img.shields.io/badge/Express-4-000000?style=flat-square&logo=express&logoColor=white" />
  <img alt="Languages" src="https://img.shields.io/badge/languages-EN%20%7C%20AR%20%7C%20DE-e0a43c?style=flat-square" />
</p>

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Project Structure](#project-structure)
- [Quick Start](#quick-start)
- [Environment Variables](#environment-variables)
- [Commands](#commands)
- [Dashboard](#dashboard)
- [API Routes](#api-routes)
- [Data and Storage](#data-and-storage)
- [Security](#security)
- [Tests](#tests)
- [Deploying to a Node.js Host](#deploying-to-a-nodejs-host)
- [Troubleshooting](#troubleshooting)

---

## Overview

**DevBot** gives a Discord server everything it needs in one place:

- **24 slash commands** (general, moderation and XP admin) that also work as prefix commands and aliases.
- A **modern, responsive web dashboard** in three languages: English, Arabic (RTL) and German.
- **Free systems for every server**: Auto Mod, Discord Logs, Tickets, Welcome, Auto Reply, Leveling and Staff Applications. There is no Premium or VIP tier.
- **Discord OAuth2 login** with a guest landing page and one-click bot invites to your servers.

> All settings are saved per server and apply right after you save them, with no bot restart.

---

## Features

### Commands and Moderation
- **24 slash commands**: 7 general and 17 moderation commands.
- **Prefix commands and aliases**: every command works with the prefix, for example `!ping`. You can add aliases from the dashboard.
- **Flexible per-command access**: disable a command, limit it to admins, allow or block roles, allow or block channels.
- **Auto-delete** for bot replies and command messages (prefix commands only).
- **Role hierarchy check** before every moderation action. The bot never touches a role at or above its own.
- **Moderation log**: every action (ban, kick, timeout, warning…) is saved to the database and sent to a log channel when `MOD_LOG_CHANNEL_ID` is set.
- **Warnings** are stored in a local database (`data/mod.db`). Old data stays compatible.
- **Automatic command sync** when the bot joins a server, plus a **Sync slash commands** button in the dashboard.
- **Bot status** is written to `data/status.json` and shown in the dashboard.
- **Clear error messages** translated into the server language instead of raw Discord error codes.

### General
- **Auto Role**: one role given to every new member.
- **Bot and dashboard language**: English, Arabic or German. The change applies to bot replies and the dashboard right away.

### Auto Mod
- Turn on and configure the built-in Discord AutoMod filters: **Bad Words, Spam, Link Filtering (allowed domains), Mention Spam (limit + raid protection), Mass Caps, Discord Invites**.
- Each filter has blocked/allowed words, exempt channels and roles, and actions: block message, alert channel, timeout in minutes.
- **Bot Spam Guard**: extra protection from message floods using a temporary timeout, because Discord does not support a timeout action on SPAM rules.
- Discord AutoMod rules keep working even when the bot is offline.

### Discord Logs
- **Over 30 loggable events**: members, roles, messages, channels and threads, and voice.
- Each event has an on/off switch, a target channel and an embed color.

### Tickets
- **Multiple ticket categories** (up to 25). Each category has a channel, a log channel, admin roles, a description and an icon.
- **Public panel** posted in a channel: buttons for categories (up to 5) or a select menu (up to 25 options).
- **Private channel per ticket** with actions: Claim, Close, Delete (with a confirm click), Add users, Copy, Reminder.
- **Separate admin and user permissions** for each action.
- **Optional working hours** with a time zone, plus a note to members when the team is off duty.
- Close a ticket when its owner leaves the server (optional).

### Welcome
- **Welcome text message** with variables: `{user}`, `{username}`, `{mention}`, `{server}`, `{count}`, `{id}`.
- **Welcome PNG image card** drawn locally (no external image service), with a custom background upload option and a preview button in the dashboard.

### Auto Reply
- **Per-server auto reply rules** (up to 50 rules, 10 triggers per rule).
- **Match types**: exact, contains, starts with. Case-insensitive matching is supported.
- **Multiple responses**: text, embed or image attachment (up to 5MB), sent as a fixed reply or a random pick.
- **Advanced options**: mention the member, cooldown per rule or per user, ignore bots and webhooks, and filter by channels and roles.
- Reply variables: `{mention}`, `{user}`, `{username}`, `{server}`, `{channel}`.

### Leveling
- **XP for member messages** with a cooldown and spam protection.
- **Reward roles** at set levels and a custom level-up message.
- **Exempt channels and roles** that do not give XP.
- `/rank` and `/leaderboard` commands, plus `/addxp` and `/resetxp` admin commands.
- XP data is saved in its own file, so changing settings never touches member progress.

### Staff Applications
- **Form builder**: unlimited questions (5 questions per Discord modal), split into steps automatically.
- **Public application panel** with a message and a button.
- **Review channel** that receives each application with accept and reject buttons.
- **Reward roles** on accept and reject, and a DM with the result.
- Each application status (pending, accepted, rejected) is shown in the dashboard.

### Dashboard and Landing Page
- **Guest landing page**: feature overview, **Add DevBot** button, **Login with Discord** button, live stats and a **Preview the dashboard** button.
- **Tabs for every system**: Overview, General, Auto Mod, General Commands, Moderation, Discord Logs, Tickets, Welcome, Auto Reply, Leveling, Applications.
- **Overview** shows bot status, latency, stats, the status of every feature and recent changes in the session.
- **Discord login** shows only the servers where you have Administrator or Manage Server. It also lets you add the bot to servers that do not have it yet.
- Modern dark design (graphite and amber), fully responsive on phone, tablet and desktop.

---

## Project Structure

```text
.
├── index.js                         # Entry point (bot + dashboard in one process)
├── package.json
├── .env.example
├── src/
│   ├── index.js                     # Starts the bot and the panel server together
│   ├── config.js                    # Reads environment variables and paths
│   ├── assets/fonts/                # Roboto font for welcome images
│   ├── bot/
│   │   ├── index.js                 # Bot setup, events, command sync, Auto Role
│   │   ├── commands/
│   │   │   ├── general.js           # ping, userinfo, serverinfo, banners, rank, leaderboard
│   │   │   └── moderation.js        # ban, unban, timeout, ..., addxp, resetxp
│   │   ├── prefix.js                # Prefix command and alias engine
│   │   ├── permissions.js           # Role and channel checks
│   │   ├── modlog.js                # Moderation log
│   │   ├── helpers.js               # Embeds and helper tools
│   │   ├── autoReply.js             # Runs auto reply rules
│   │   ├── spamGuard.js             # Auto timeout for message floods
│   │   ├── discordLogs.js           # Sends server events to log channels
│   │   ├── tickets.js               # Ticket system
│   │   ├── welcome.js               # Welcome text and images
│   │   ├── leveling.js              # XP and level-ups
│   │   └── applications.js          # Staff application system
│   ├── server/
│   │   ├── app.js                   # Express app and all API routes
│   │   ├── index.js                 # Runs the panel alone
│   │   ├── oauth.js                 # Discord OAuth2 login
│   │   └── discordApi.js            # Discord API calls
│   ├── db/database.js               # Local database (sql.js) for warnings and logs
│   ├── lib/                         # System configs, translations, guard, status
│   │   ├── autoReplyConfig.js
│   │   ├── automodConfig.js
│   │   ├── logConfig.js
│   │   ├── ticketConfig.js
│   │   ├── welcomeConfig.js
│   │   ├── levelingConfig.js
│   │   ├── applicationConfig.js
│   │   ├── i18n.js
│   │   └── ...
│   └── public/                      # Dashboard (HTML/CSS/JS, no build step)
│       ├── index.html
│       ├── styles.css
│       ├── app.js
│       ├── logo.png
│       └── favicon.png
├── data/                            # Runtime data (not in Git)
└── tests/run.js                     # Automated tests
```

---

## Quick Start

**Requirements:** Node.js 18 or newer.

```bash
# 1) Install packages
npm install

# 2) Create the environment file
cp .env.example .env
# Set DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET and PANEL_API_KEY

# 3) Start the bot and the dashboard together
npm start
```

- The dashboard runs on `http://localhost:9683` (change it with `PORT`).
- To run them separately:

```bash
npm run bot     # Bot only
npm run panel   # Dashboard only
```

### Discord Developer Portal Setup

1. In **Bot**, turn on `Message Content Intent` and `Server Members Intent`.
   > `Message Content Intent` is required for prefix commands, Auto Reply, Leveling and Spam Guard, because Discord sends no message text without it.
2. In **OAuth2 → General**, copy `Client ID` and `Client Secret` into `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`.
3. In **OAuth2 → Redirects**, add the redirect URL:
   ```text
   https://<your-dashboard-host>/auth/callback
   ```
   Example: `https://devbot.freesrv.com/auth/callback` (for local testing: `http://localhost:9683/auth/callback`).
4. For Auto Role: give the bot `Manage Roles` and put its role above the selected role.
5. For moderation: give the bot `Manage Roles`, `Manage Messages`, `Manage Channels`, `Ban Members`, `Kick Members`, `Moderate Members` and `Manage Server` for AutoMod rules. The **Add DevBot** invite link in the dashboard asks for these permissions plus `applications.commands`.

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `DISCORD_TOKEN` | Yes | Bot token |
| `DISCORD_CLIENT_ID` | Yes, for login | Client ID from the Discord Developer Portal |
| `DISCORD_CLIENT_SECRET` | Yes, for login | Client Secret from the Discord Developer Portal |
| `PANEL_API_KEY` | Yes (strongly recommended) | Key that protects dashboard write API calls |
| `OAUTH_REDIRECT_URI` | No | Redirect URL if it is not the public dashboard URL |
| `DASHBOARD_OWNER_IDS` | No | Discord user IDs allowed to edit settings (default: bot application owner) |
| `GUILD_ID` | No | Server to sync slash commands to right away |
| `DASHBOARD_URL` | No | Public dashboard URL |
| `PORT` | No | Dashboard port (default `9683`) |
| `HOST` | No | Listen address (default `0.0.0.0`) |
| `PREFIX` | No | Prefix for alias commands (default `!`) |
| `MOD_LOG_CHANNEL_ID` | No | Moderation log channel |
| `AUTO_DELETE_MS` | No | Auto-delete delay for prefix replies in milliseconds (default `5000`) |

---

## Commands

### General (7)

| Command | Description |
|---|---|
| `/ping` | Bot response time |
| `/userinfo [member]` | Member information |
| `/serverinfo` | Server information |
| `/userbanner [user]` | User profile banner |
| `/serverbanner` | Server banner |
| `/rank [member]` | Member level and rank |
| `/leaderboard` | Top members by XP |

### Moderation (17 — admin only by default)

| Command | Description |
|---|---|
| `/ban <member> [reason] [delete_days]` | Ban a member |
| `/unban <user_id> [reason]` | Unban a user |
| `/timeout <member> <minutes> [reason]` | Temporary timeout (1–40320 minutes) |
| `/untimeout <member> [reason]` | Remove a timeout |
| `/kick <member> [reason]` | Kick a member |
| `/warn <member> [reason]` | Warn a member and save it |
| `/warn_list <member>` | Show warnings for a member |
| `/unwarn <warning_id>` | Delete a warning |
| `/clear <amount>` | Delete 1–100 messages |
| `/hide [channel]` / `/show [channel]` | Hide or show a channel |
| `/lock [channel]` / `/unlock [channel]` | Lock or unlock a channel |
| `/voice_mute <member> [mute] [reason]` | Server mute or unmute in voice |
| `/voice_kick <member> [reason]` | Disconnect a member from voice |
| `/addxp <member> <amount>` | Add XP to a member |
| `/resetxp <member>` | Reset a member's XP and level |

> Every command also works with the prefix, for example `!ban @member spam`. You can add aliases from the command editor in the dashboard.

---

## Dashboard

- Open the dashboard and press **Login with Discord** to view and edit your server settings.
- Without login, the dashboard is read-only. A guest can still add the bot to a server with the **Add DevBot** button.
- **Your Discord servers** lists the servers where you have Administrator or Manage Server, with a badge for servers that have the bot.
- Every command has an on/off switch and an edit button (aliases, roles, channels, auto-delete, admin only), plus a **Reset to defaults** button.
- **Language** in the General tab changes the bot language and the dashboard language together. Arabic sets the layout to right-to-left.

---

## API Routes

All edit requests need a valid login session or the `X-Panel-Key` header.

| Route | Description |
|---|---|
| `GET /api/health` | Health check |
| `GET /api/status` | Bot and dashboard status |
| `GET /api/me` | Logged-in user and their servers |
| `POST /api/discord/sync` | Re-sync slash commands |
| `GET /auth/login` | Start Discord login |
| `GET /auth/callback` | Discord login redirect URI |
| `POST /auth/logout` | Log out |
| `GET /api/commands` | All commands |
| `PUT /api/commands/:name` | Update a command |
| `POST /api/commands/:name/reset` | Reset a command to defaults |
| `GET /api/discord/guilds` | Bot servers |
| `GET /api/discord/guilds/:id/roles` | Server roles |
| `GET /api/discord/guilds/:id/channels` | Server channels |
| `GET /api/guilds/:id/settings` · `PUT` | General settings (Auto Role and language) |
| `GET /api/guilds/:id/logs` · `PUT /logs/:type` | Discord Logs settings |
| `GET /api/guilds/:id/leveling` · `PUT` | Leveling settings |
| `GET /api/guilds/:id/leveling/leaderboard` | XP leaderboard |
| `GET /api/guilds/:id/welcome` · `PUT` | Welcome settings |
| `POST /api/guilds/:id/welcome/background` | Upload a welcome background |
| `POST /api/guilds/:id/welcome/preview` | Preview the welcome image |
| `GET /api/guilds/:id/tickets` | Ticket settings |
| `PUT /api/guilds/:id/tickets/settings` | General ticket settings |
| `POST /api/guilds/:id/tickets/categories` | Add a ticket category |
| `PUT /api/guilds/:id/tickets/categories/:categoryId` | Edit a category |
| `DELETE /api/guilds/:id/tickets/categories/:categoryId` | Delete a category |
| `POST /api/guilds/:id/tickets/panel` | Post the ticket panel |
| `GET /api/guilds/:id/applications` | Application settings |
| `PUT /api/guilds/:id/applications/settings` | Edit application settings |
| `POST /api/guilds/:id/applications/questions` | Add a question |
| `PUT /api/guilds/:id/applications/questions/:questionId` | Edit a question |
| `DELETE /api/guilds/:id/applications/questions/:questionId` | Delete a question |
| `POST /api/guilds/:id/applications/panel` | Post the application panel |
| `GET /api/guilds/:id/automod-pending` · `PUT /:key` | Local AutoMod settings (exemptions and Spam Guard) |
| `GET /api/guilds/:id/spam-guard` · `PUT` | Spam Guard settings |
| `GET /api/guilds/:id/auto-reply` | Auto Reply rules |
| `POST /api/guilds/:id/auto-reply/rules` | Add a rule |
| `PUT /api/guilds/:id/auto-reply/rules/:ruleId` | Edit a rule |
| `DELETE /api/guilds/:id/auto-reply/rules/:ruleId` | Delete a rule |
| `POST /api/guilds/:id/auto-reply/rules/:ruleId/attachment` | Upload a rule image |
| `GET /api/discord/guilds/:id/automod` | Read Discord AutoMod rules |
| `POST /api/discord/guilds/:id/automod` | Create an AutoMod rule |
| `PATCH /api/discord/guilds/:id/automod/:ruleId` | Enable or disable a rule |
| `DELETE /api/discord/guilds/:id/automod/:ruleId` | Delete a rule |

---

## Data and Storage

All data is saved locally in the `data/` folder (not committed to Git):

| File | Content |
|---|---|
| `data/mod.db` | Warnings and moderation log (sql.js) |
| `data/status.json` | Current bot status |
| `data/guild_settings.json` | Auto Role and language per server |
| `data/command_config.json` | Command settings |
| `data/log_config.json` | Discord Logs settings |
| `data/automod_config.json` | AutoMod exemptions and Spam Guard |
| `data/auto_reply_config.json` | Auto Reply rules |
| `data/auto_reply_attachments/` | Auto Reply images |
| `data/welcome_config.json` · `data/welcome_backgrounds/` | Welcome settings and backgrounds |
| `data/leveling_config.json` · `data/levels.json` | Leveling settings and XP data |
| `data/ticket_config.json` | Ticket settings and open tickets |
| `data/application_config.json` | Application settings and requests |

---

## Security

- `X-Panel-Key` is compared in constant time (`timingSafeEqual`).
- Read requests are public (status, commands, servers). Edit requests need a Discord login session or a valid `PANEL_API_KEY`; otherwise they return `401`.
- Rate limiting, a `64kb` request body limit and security headers (CSP, `X-Frame-Options`, `nosniff`).
- All input is checked before it is saved.
- Secrets stay out of Git: `.env` and `data/` are ignored.

---

## Tests

```bash
npm test
```

The tests cover config merging, permission checks, old database migration, every command definition, the prefix command parser, the Auto Reply, Leveling, Welcome, Tickets and Applications systems, and the API guard and routes.

> Tests do not connect to Discord. Running the bot for real needs a valid `DISCORD_TOKEN` and an internet connection.

---

## Deploying to a Node.js Host

1. Choose **Node.js**, not Python.
2. When asked for the **Startup file**, choose `index.js`.
3. Add these in **Environment Variables** in the host panel:
   `DISCORD_TOKEN`, `PANEL_API_KEY`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, and optionally `GUILD_ID`, `MOD_LOG_CHANNEL_ID`, `DASHBOARD_URL`, `PORT`.
   > The `.env` file is not in Git, so set the variables in the host panel or create a `.env` file on the server.
4. Add the redirect URL in the Discord Developer Portal: `https://<your-dashboard-host>/auth/callback`.
5. Start the server. It installs packages and runs the bot and the dashboard together. If `DISCORD_TOKEN` is missing, the dashboard still runs and shows the bot status and the error reason instead of stopping the server.

> The dashboard port must match the public port the host gives you (usually `PORT`). If the host gives a fixed port, set `PORT` to it.

---

## Troubleshooting

### Slash commands do not show in Discord
1. The bot must be added with the `applications.commands` and `bot` scopes. Add it again from the **Add DevBot** button in the dashboard.
2. Press **Sync slash commands** in the dashboard, or restart the bot (it syncs automatically when it joins a server).
3. After the sync, close and reopen Discord (`Ctrl+R`) to refresh the command list.
4. Make sure `GUILD_ID` (if you use it) is the correct server ID.

### Auto Reply, prefix commands or Leveling do not work
- Turn on `Message Content Intent` in the Discord Developer Portal, then restart the bot.

### Auto Role or moderation actions fail
- Make sure the bot role is above the target role and that the bot has the needed permissions.

---

<p align="center"><sub>DevBot · Built for Discord servers</sub></p>
