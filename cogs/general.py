from typing import Optional

import discord
from discord import app_commands
from discord.ext import commands


class General(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(name="ping", description="Check bot latency")
    async def ping(self, interaction: discord.Interaction):
        latency_ms = round(self.bot.latency * 1000)
        await interaction.response.send_message(f"Pong! {latency_ms}ms", ephemeral=True)

    @app_commands.command(name="userinfo", description="Show information about a user")
    @app_commands.describe(member="Member to inspect (defaults to you)")
    async def userinfo(self, interaction: discord.Interaction, member: Optional[discord.Member] = None):
        if interaction.guild is None:
            await interaction.response.send_message("This command can only be used in a server.", ephemeral=True)
            return

        target = member or interaction.user
        if not isinstance(target, discord.Member):
            await interaction.response.send_message("Could not resolve member.", ephemeral=True)
            return

        roles = [role.mention for role in target.roles if role != interaction.guild.default_role]
        roles_text = ", ".join(roles[-10:]) if roles else "None"

        color = target.color if target.color.value else discord.Color.blurple()
        embed = discord.Embed(title=f"User Info - {target}", color=color)
        embed.set_thumbnail(url=target.display_avatar.url)
        embed.add_field(name="ID", value=f"`{target.id}`", inline=True)
        embed.add_field(name="Bot", value="Yes" if target.bot else "No", inline=True)
        embed.add_field(name="Top Role", value=target.top_role.mention, inline=True)
        embed.add_field(name="Account Created", value=discord.utils.format_dt(target.created_at, style="R"), inline=True)
        embed.add_field(
            name="Joined Server",
            value=discord.utils.format_dt(target.joined_at, style="R") if target.joined_at else "Unknown",
            inline=True,
        )
        embed.add_field(name=f"Roles ({len(roles)})", value=roles_text, inline=False)

        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="serverinfo", description="Show information about this server")
    async def serverinfo(self, interaction: discord.Interaction):
        guild = interaction.guild
        if guild is None:
            await interaction.response.send_message("This command can only be used in a server.", ephemeral=True)
            return

        embed = discord.Embed(title=guild.name, color=discord.Color.green())
        if guild.icon:
            embed.set_thumbnail(url=guild.icon.url)
        if guild.banner:
            embed.set_image(url=guild.banner.url)

        embed.add_field(name="Server ID", value=f"`{guild.id}`", inline=True)
        embed.add_field(name="Owner", value=guild.owner.mention if guild.owner else "Unknown", inline=True)
        embed.add_field(name="Members", value=str(guild.member_count), inline=True)
        embed.add_field(name="Text Channels", value=str(len(guild.text_channels)), inline=True)
        embed.add_field(name="Voice Channels", value=str(len(guild.voice_channels)), inline=True)
        embed.add_field(name="Boost Level", value=str(guild.premium_tier), inline=True)

        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="userbanner", description="Show a user's profile banner")
    @app_commands.describe(user="User to inspect (defaults to you)")
    async def userbanner(self, interaction: discord.Interaction, user: Optional[discord.User] = None):
        target = user or interaction.user
        fetched_user = await self.bot.fetch_user(target.id)

        if not fetched_user.banner:
            await interaction.response.send_message(f"{fetched_user} does not have a banner.", ephemeral=True)
            return

        embed = discord.Embed(title=f"Banner - {fetched_user}", color=discord.Color.blurple())
        embed.set_image(url=fetched_user.banner.url)
        await interaction.response.send_message(embed=embed)

    @app_commands.command(name="serverbanner", description="Show this server's banner")
    async def serverbanner(self, interaction: discord.Interaction):
        guild = interaction.guild
        if guild is None:
            await interaction.response.send_message("This command can only be used in a server.", ephemeral=True)
            return

        if not guild.banner:
            await interaction.response.send_message("This server does not have a banner.", ephemeral=True)
            return

        embed = discord.Embed(title=f"Server Banner - {guild.name}", color=discord.Color.green())
        embed.set_image(url=guild.banner.url)
        await interaction.response.send_message(embed=embed)


async def setup(bot: commands.Bot):
    await bot.add_cog(General(bot))