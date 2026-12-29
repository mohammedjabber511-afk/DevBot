import datetime
import os
import sqlite3
from typing import Optional

import discord
from discord import app_commands
from discord.ext import commands


class Moderation(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot
        base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        data_dir = os.path.join(base_dir, "data")
        os.makedirs(data_dir, exist_ok=True)
        self.db_path = os.path.join(data_dir, "mod.db")
        self._init_db()

    def _init_db(self) -> None:
        with sqlite3.connect(self.db_path) as conn:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS warnings (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    guild_id INTEGER NOT NULL,
                    user_id INTEGER NOT NULL,
                    moderator_id INTEGER NOT NULL,
                    reason TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.commit()

    def _add_warning(self, guild_id: int, user_id: int, mod_id: int, reason: str) -> int:
        now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
        with sqlite3.connect(self.db_path) as conn:
            cur = conn.execute(
                """
                INSERT INTO warnings (guild_id, user_id, moderator_id, reason, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (guild_id, user_id, mod_id, reason, now),
            )
            conn.commit()
            return int(cur.lastrowid)

    def _get_warnings(self, guild_id: int, user_id: int):
        with sqlite3.connect(self.db_path) as conn:
            cur = conn.execute(
                """
                SELECT id, moderator_id, reason, created_at
                FROM warnings
                WHERE guild_id = ? AND user_id = ?
                ORDER BY id ASC
                """,
                (guild_id, user_id),
            )
            return cur.fetchall()

    def _remove_warning(self, guild_id: int, warn_id: int) -> int:
        with sqlite3.connect(self.db_path) as conn:
            cur = conn.execute(
                "DELETE FROM warnings WHERE guild_id = ? AND id = ?",
                (guild_id, warn_id),
            )
            conn.commit()
            return cur.rowcount

    def _can_moderate_member(self, interaction: discord.Interaction, target: discord.Member) -> Optional[str]:
        if interaction.guild is None:
            return "This command can only be used in a server."
        if target == interaction.guild.me:
            return "I cannot moderate myself."
        if target == interaction.user:
            return "You cannot moderate yourself."
        me = interaction.guild.me
        if me and target.top_role >= me.top_role:
            return "Target has an equal or higher role than me."
        if isinstance(interaction.user, discord.Member) and interaction.user != interaction.guild.owner:
            if target.top_role >= interaction.user.top_role:
                return "Target has an equal or higher role than you."
        return None

    @app_commands.command(name="ban", description="Ban a member from the server")
    @app_commands.describe(member="Member to ban", reason="Reason", delete_days="Delete message history (0-7 days)")
    @app_commands.default_permissions(administrator=True)
    async def ban(
        self,
        interaction: discord.Interaction,
        member: discord.Member,
        reason: str = "No reason provided",
        delete_days: app_commands.Range[int, 0, 7] = 0,
    ):
        err = self._can_moderate_member(interaction, member)
        if err:
            await interaction.response.send_message(err, ephemeral=True)
            return

        await member.ban(reason=reason, delete_message_days=delete_days)
        await interaction.response.send_message(f"Banned {member.mention} | Reason: {reason}")

    @app_commands.command(name="unban", description="Unban a user by their Discord ID")
    @app_commands.describe(user_id="User ID to unban", reason="Reason")
    @app_commands.default_permissions(administrator=True)
    async def unban(self, interaction: discord.Interaction, user_id: str, reason: str = "No reason provided"):
        if interaction.guild is None:
            return
        try:
            uid = int(user_id.strip())
        except ValueError:
            await interaction.response.send_message("Invalid user ID.", ephemeral=True)
            return

        user = discord.Object(id=uid)
        await interaction.guild.unban(user, reason=reason)
        await interaction.response.send_message(f"Unbanned user `{uid}` | Reason: {reason}")

    @app_commands.command(name="timeout", description="Timeout a member for a number of minutes")
    @app_commands.describe(member="Member to timeout", minutes="Duration in minutes (1 to 40320)", reason="Reason")
    @app_commands.default_permissions(administrator=True)
    async def timeout(
        self,
        interaction: discord.Interaction,
        member: discord.Member,
        minutes: app_commands.Range[int, 1, 40320],
        reason: str = "No reason provided",
    ):
        err = self._can_moderate_member(interaction, member)
        if err:
            await interaction.response.send_message(err, ephemeral=True)
            return

        until = discord.utils.utcnow() + datetime.timedelta(minutes=minutes)
        await member.timeout(until, reason=reason)
        await interaction.response.send_message(f"Timed out {member.mention} for {minutes}m | Reason: {reason}")

    @app_commands.command(name="untimeout", description="Remove timeout from a member")
    @app_commands.describe(member="Member to untimeout", reason="Reason")
    @app_commands.default_permissions(administrator=True)
    async def untimeout(self, interaction: discord.Interaction, member: discord.Member, reason: str = "No reason provided"):
        err = self._can_moderate_member(interaction, member)
        if err:
            await interaction.response.send_message(err, ephemeral=True)
            return

        await member.timeout(None, reason=reason)
        await interaction.response.send_message(f"Removed timeout from {member.mention} | Reason: {reason}")

    @app_commands.command(name="kick", description="Kick a member from the server")
    @app_commands.describe(member="Member to kick", reason="Reason")
    @app_commands.default_permissions(administrator=True)
    async def kick(self, interaction: discord.Interaction, member: discord.Member, reason: str = "No reason provided"):
        err = self._can_moderate_member(interaction, member)
        if err:
            await interaction.response.send_message(err, ephemeral=True)
            return

        await member.kick(reason=reason)
        await interaction.response.send_message(f"Kicked {member.mention} | Reason: {reason}")

    @app_commands.command(name="warn", description="Warn a member and save it")
    @app_commands.describe(member="Member to warn", reason="Reason")
    @app_commands.default_permissions(administrator=True)
    async def warn(self, interaction: discord.Interaction, member: discord.Member, reason: str = "No reason provided"):
        if interaction.guild is None:
            return
        warn_id = self._add_warning(interaction.guild.id, member.id, interaction.user.id, reason)
        await interaction.response.send_message(f"Warned {member.mention} (ID: `#{warn_id}`) | Reason: {reason}")

    @app_commands.command(name="warn_list", description="List warnings for a member")
    @app_commands.describe(member="Member to inspect")
    @app_commands.default_permissions(administrator=True)
    async def warn_list(self, interaction: discord.Interaction, member: discord.Member):
        if interaction.guild is None:
            return
        rows = self._get_warnings(interaction.guild.id, member.id)
        if not rows:
            await interaction.response.send_message(f"{member.mention} has no warnings.", ephemeral=True)
            return

        lines = [f"`#{wid}` - {reason} (by <@{mod_id}>, {created_at})" for wid, mod_id, reason, created_at in rows]
        embed = discord.Embed(title=f"Warnings for {member}", description="\n".join(lines[:25]), color=discord.Color.orange())
        await interaction.response.send_message(embed=embed, ephemeral=True)

    @app_commands.command(name="unwarn", description="Remove a warning by its ID")
    @app_commands.describe(warning_id="Warning ID shown in /warn_list")
    @app_commands.default_permissions(administrator=True)
    async def unwarn(self, interaction: discord.Interaction, warning_id: int):
        if interaction.guild is None:
            return
        removed = self._remove_warning(interaction.guild.id, warning_id)
        if removed == 0:
            await interaction.response.send_message(f"Warning `#{warning_id}` was not found.", ephemeral=True)
            return
        await interaction.response.send_message(f"Removed warning `#{warning_id}`.", ephemeral=True)

    @app_commands.command(name="clear", description="Delete messages from the current channel")
    @app_commands.describe(amount="Number of messages (1-100)")
    @app_commands.default_permissions(administrator=True)
    async def clear(self, interaction: discord.Interaction, amount: app_commands.Range[int, 1, 100]):
        if not isinstance(interaction.channel, discord.TextChannel):
            await interaction.response.send_message("This command only works in text channels.", ephemeral=True)
            return

        await interaction.response.defer(ephemeral=True)
        deleted = await interaction.channel.purge(limit=amount)
        await interaction.followup.send(f"Deleted {len(deleted)} messages.", ephemeral=True)

    @app_commands.command(name="hide", description="Hide a text channel from @everyone")
    @app_commands.describe(channel="Channel to hide (defaults to current)")
    @app_commands.default_permissions(administrator=True)
    async def hide(self, interaction: discord.Interaction, channel: Optional[discord.TextChannel] = None):
        if interaction.guild is None:
            return
        target = channel or interaction.channel
        if not isinstance(target, discord.TextChannel):
            await interaction.response.send_message("Select a text channel.", ephemeral=True)
            return

        overwrite = target.overwrites_for(interaction.guild.default_role)
        overwrite.view_channel = False
        await target.set_permissions(interaction.guild.default_role, overwrite=overwrite)
        await interaction.response.send_message(f"Hidden {target.mention}.")

    @app_commands.command(name="show", description="Show a text channel to @everyone")
    @app_commands.describe(channel="Channel to show (defaults to current)")
    @app_commands.default_permissions(administrator=True)
    async def show(self, interaction: discord.Interaction, channel: Optional[discord.TextChannel] = None):
        if interaction.guild is None:
            return
        target = channel or interaction.channel
        if not isinstance(target, discord.TextChannel):
            await interaction.response.send_message("Select a text channel.", ephemeral=True)
            return

        overwrite = target.overwrites_for(interaction.guild.default_role)
        overwrite.view_channel = None
        await target.set_permissions(interaction.guild.default_role, overwrite=overwrite)
        await interaction.response.send_message(f"Shown {target.mention}.")

    @app_commands.command(name="lock", description="Lock sending messages in a text channel for @everyone")
    @app_commands.describe(channel="Channel to lock (defaults to current)")
    @app_commands.default_permissions(administrator=True)
    async def lock(self, interaction: discord.Interaction, channel: Optional[discord.TextChannel] = None):
        if interaction.guild is None:
            return
        target = channel or interaction.channel
        if not isinstance(target, discord.TextChannel):
            await interaction.response.send_message("Select a text channel.", ephemeral=True)
            return

        overwrite = target.overwrites_for(interaction.guild.default_role)
        overwrite.send_messages = False
        await target.set_permissions(interaction.guild.default_role, overwrite=overwrite)
        await interaction.response.send_message(f"Locked {target.mention}.")

    @app_commands.command(name="unlock", description="Unlock sending messages in a text channel for @everyone")
    @app_commands.describe(channel="Channel to unlock (defaults to current)")
    @app_commands.default_permissions(administrator=True)
    async def unlock(self, interaction: discord.Interaction, channel: Optional[discord.TextChannel] = None):
        if interaction.guild is None:
            return
        target = channel or interaction.channel
        if not isinstance(target, discord.TextChannel):
            await interaction.response.send_message("Select a text channel.", ephemeral=True)
            return

        overwrite = target.overwrites_for(interaction.guild.default_role)
        overwrite.send_messages = None
        await target.set_permissions(interaction.guild.default_role, overwrite=overwrite)
        await interaction.response.send_message(f"Unlocked {target.mention}.")

    @app_commands.command(name="voice_mute", description="Server mute or unmute a member in voice")
    @app_commands.describe(member="Target member", mute="True to mute, False to unmute", reason="Reason")
    @app_commands.default_permissions(administrator=True)
    async def voice_mute(
        self,
        interaction: discord.Interaction,
        member: discord.Member,
        mute: bool = True,
        reason: str = "No reason provided",
    ):
        if not member.voice or not member.voice.channel:
            await interaction.response.send_message("Member is not in a voice channel.", ephemeral=True)
            return

        await member.edit(mute=mute, reason=reason)
        state = "Server muted" if mute else "Server unmuted"
        await interaction.response.send_message(f"{state} {member.mention} | Reason: {reason}")

    @app_commands.command(name="voice_kick", description="Disconnect a member from their voice channel")
    @app_commands.describe(member="Target member", reason="Reason")
    @app_commands.default_permissions(administrator=True)
    async def voice_kick(self, interaction: discord.Interaction, member: discord.Member, reason: str = "No reason provided"):
        if not member.voice or not member.voice.channel:
            await interaction.response.send_message("Member is not in a voice channel.", ephemeral=True)
            return

        await member.move_to(None, reason=reason)
        await interaction.response.send_message(f"Disconnected {member.mention} from voice | Reason: {reason}")


async def setup(bot: commands.Bot):
    await bot.add_cog(Moderation(bot))