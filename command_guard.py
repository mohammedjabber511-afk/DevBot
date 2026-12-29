import json
import time
from pathlib import Path
import discord

CONFIG_PATH = Path(__file__).resolve().parent / "data" / "command_config.json"
_CACHE = {"ts": 0.0, "data": {}}


def _get_config() -> dict:
    now = time.monotonic()
    if now - _CACHE["ts"] < 2.0 and _CACHE["data"]:
        return _CACHE["data"]
    if CONFIG_PATH.exists():
        try:
            with CONFIG_PATH.open("r", encoding="utf-8") as f:
                _CACHE["data"] = json.load(f)
                _CACHE["ts"] = now
        except Exception:
            pass
    return _CACHE["data"]


async def check_command_allowed(interaction: discord.Interaction) -> bool:
    if interaction.command is None:
        return True
    cfg = _get_config().get(interaction.command.name)
    if not cfg:
        return True

    if not cfg.get("enabled", True):
        await interaction.response.send_message("This command is currently disabled in the panel.", ephemeral=True)
        return False

    member = interaction.user if isinstance(interaction.user, discord.Member) else None
    is_admin = bool(member and member.guild_permissions.administrator)

    if cfg.get("admin_only", False) and not is_admin:
        await interaction.response.send_message("Administrator permission is required for this command.", ephemeral=True)
        return False

    channel_id = interaction.channel_id
    disabled_channels = cfg.get("disabled_channels") or []
    if channel_id in disabled_channels and not is_admin:
        await interaction.response.send_message("This command is disabled in this channel.", ephemeral=True)
        return False

    enabled_channels = cfg.get("enabled_channels") or []
    if enabled_channels and channel_id not in enabled_channels and not is_admin:
        await interaction.response.send_message("This command is not allowed in this channel.", ephemeral=True)
        return False

    if member and not is_admin:
        user_role_ids = {r.id for r in member.roles}
        disabled_roles = set(cfg.get("disabled_roles") or [])
        if user_role_ids & disabled_roles:
            await interaction.response.send_message("Your role is disabled from using this command.", ephemeral=True)
            return False

        enabled_roles = set(cfg.get("enabled_roles") or [])
        if enabled_roles and not (user_role_ids & enabled_roles):
            await interaction.response.send_message("You do not have an enabled role for this command.", ephemeral=True)
            return False

    return True