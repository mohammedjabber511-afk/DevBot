import json
import os
from pathlib import Path
from typing import Dict, List, Optional

import httpx
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

load_dotenv()

BASE_DIR = Path(__file__).resolve().parents[1]
CONFIG_PATH = BASE_DIR / "data" / "command_config.json"
FRONTEND_DIR = BASE_DIR / "frontend"

DISCORD_TOKEN = os.getenv("DISCORD_TOKEN", "")
PANEL_API_KEY = os.getenv("PANEL_API_KEY", "")
DISCORD_API = "https://discord.com/api/v10"

DEFAULT_COMMANDS: Dict[str, dict] = {
    # General Commands
    "ping": {
        "category": "general",
        "description": "Check bot response time",
        "enabled": True,
        "admin_only": False,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "userinfo": {
        "category": "general",
        "description": "Display user information",
        "enabled": True,
        "admin_only": False,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "serverinfo": {
        "category": "general",
        "description": "Display server information",
        "enabled": True,
        "admin_only": False,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "userbanner": {
        "category": "general",
        "description": "Display user profile banner",
        "enabled": True,
        "admin_only": False,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "serverbanner": {
        "category": "general",
        "description": "Display server banner",
        "enabled": True,
        "admin_only": False,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    # Moderation Commands
    "ban": {
        "category": "moderation",
        "description": "Ban a member from the server",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "unban": {
        "category": "moderation",
        "description": "Unban a user by Discord ID",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "timeout": {
        "category": "moderation",
        "description": "Timeout a member for minutes",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "untimeout": {
        "category": "moderation",
        "description": "Remove timeout from a member",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "kick": {
        "category": "moderation",
        "description": "Kick a member from the server",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "warn": {
        "category": "moderation",
        "description": "Warn a member and save to DB",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "warn_list": {
        "category": "moderation",
        "description": "List warnings for a member",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "unwarn": {
        "category": "moderation",
        "description": "Remove a warning by ID",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "clear": {
        "category": "moderation",
        "description": "Delete messages from channel",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "hide": {
        "category": "moderation",
        "description": "Hide a text channel",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "show": {
        "category": "moderation",
        "description": "Show a text channel",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "lock": {
        "category": "moderation",
        "description": "Lock a text channel",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "unlock": {
        "category": "moderation",
        "description": "Unlock a text channel",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "voice_mute": {
        "category": "moderation",
        "description": "Server mute/unmute in voice",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
    "voice_kick": {
        "category": "moderation",
        "description": "Disconnect member from voice",
        "enabled": True,
        "admin_only": True,
        "aliases": [],
        "enabled_roles": [],
        "disabled_roles": [],
        "enabled_channels": [],
        "disabled_channels": [],
        "auto_delete_bot_reply": False,
        "auto_delete_command_message": False,
    },
}

app = FastAPI(title="DevBot Web Panel API")
app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")


def verify_key(x_panel_key: Optional[str] = Header(default=None)):
    if PANEL_API_KEY and x_panel_key != PANEL_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing X-Panel-Key.")


def save_command_config(data: Dict[str, dict]) -> None:
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    with CONFIG_PATH.open("w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)


def load_command_config() -> Dict[str, dict]:
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not CONFIG_PATH.exists():
        save_command_config(DEFAULT_COMMANDS)
        return {k: dict(v) for k, v in DEFAULT_COMMANDS.items()}

    with CONFIG_PATH.open("r", encoding="utf-8") as f:
        data = json.load(f)

    merged = {k: dict(v) for k, v in DEFAULT_COMMANDS.items()}
    for name, cfg in data.items():
        if name in merged and isinstance(cfg, dict):
            merged[name].update(cfg)
    return merged


class CommandUpdate(BaseModel):
    enabled: bool
    admin_only: bool = False
    aliases: List[str] = Field(default_factory=list)
    enabled_roles: List[str] = Field(default_factory=list)
    disabled_roles: List[str] = Field(default_factory=list)
    enabled_channels: List[str] = Field(default_factory=list)
    disabled_channels: List[str] = Field(default_factory=list)
    auto_delete_bot_reply: bool = False
    auto_delete_command_message: bool = False


async def discord_get(path: str):
    if not DISCORD_TOKEN:
        raise HTTPException(status_code=500, detail="DISCORD_TOKEN is not configured.")
    headers = {"Authorization": f"Bot {DISCORD_TOKEN}"}
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.get(f"{DISCORD_API}{path}", headers=headers)
        if resp.status_code >= 400:
            detail = resp.text
            try:
                parsed = resp.json()
                if isinstance(parsed, dict) and parsed.get("message"):
                    detail = f"{parsed['message']} (code {parsed.get('code', resp.status_code)})"
            except Exception:
                pass
            raise HTTPException(status_code=resp.status_code, detail=detail)
        return resp.json()


@app.get("/")
def serve_index():
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/api/commands", dependencies=[Depends(verify_key)])
def get_commands(category: Optional[str] = None):
    cfg = load_command_config()
    items = []
    for name, info in cfg.items():
        if category and info.get("category") != category:
            continue
        items.append({"name": name, **info})
    return items


@app.put("/api/commands/{command_name}", dependencies=[Depends(verify_key)])
def update_command(command_name: str, payload: CommandUpdate):
    cfg = load_command_config()
    if command_name not in cfg:
        raise HTTPException(status_code=404, detail="Command not found.")

    clean_aliases = []
    for alias in payload.aliases:
        a = alias.strip().lstrip("/").lower()
        if a and a not in clean_aliases:
            clean_aliases.append(a)

    cfg[command_name].update(
        {
            "enabled": payload.enabled,
            "admin_only": payload.admin_only,
            "aliases": clean_aliases,
            "enabled_roles": [str(x).strip() for x in payload.enabled_roles if str(x).strip()],
            "disabled_roles": [str(x).strip() for x in payload.disabled_roles if str(x).strip()],
            "enabled_channels": [str(x).strip() for x in payload.enabled_channels if str(x).strip()],
            "disabled_channels": [str(x).strip() for x in payload.disabled_channels if str(x).strip()],
            "auto_delete_bot_reply": payload.auto_delete_bot_reply,
            "auto_delete_command_message": payload.auto_delete_command_message,
        }
    )
    save_command_config(cfg)
    return {"name": command_name, **cfg[command_name]}


@app.get("/api/discord/guilds", dependencies=[Depends(verify_key)])
async def get_guilds():
    guilds = await discord_get("/users/@me/guilds")
    return [{"id": str(g["id"]), "name": g["name"]} for g in guilds]


@app.get("/api/discord/guilds/{guild_id}/roles", dependencies=[Depends(verify_key)])
async def get_guild_roles(guild_id: str):
    roles = await discord_get(f"/guilds/{guild_id}/roles")
    filtered = [
        {
            "id": str(r["id"]),
            "name": r["name"],
            "color": r.get("color", 0),
            "position": r.get("position", 0),
        }
        for r in roles
        if r.get("name") != "@everyone"
    ]
    filtered.sort(key=lambda x: x["position"], reverse=True)
    return filtered


@app.get("/api/discord/guilds/{guild_id}/channels", dependencies=[Depends(verify_key)])
async def get_guild_channels(guild_id: str):
    channels = await discord_get(f"/guilds/{guild_id}/channels")
    allowed_types = {0, 2, 5, 15}
    filtered = [
        {
            "id": str(c["id"]),
            "name": c["name"],
            "type": c.get("type", 0),
            "position": c.get("position", 0),
        }
        for c in channels
        if c.get("type") in allowed_types
    ]
    filtered.sort(key=lambda x: (x["type"], x["position"]))
    return filtered