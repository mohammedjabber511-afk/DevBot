import os
import discord
from discord import app_commands
from discord.ext import commands
from dotenv import load_dotenv

from command_guard import check_command_allowed

load_dotenv()

GUILD_ID = 0  # Optional: put your server ID here for instant slash command sync


class FullBot(commands.Bot):
    def __init__(self):
        intents = discord.Intents.default()
        intents.message_content = True
        intents.members = True
        super().__init__(command_prefix="!", intents=intents)

    async def setup_hook(self):
        self.tree.interaction_check = check_command_allowed

        cogs_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cogs")
        os.makedirs(cogs_dir, exist_ok=True)

        for filename in sorted(os.listdir(cogs_dir)):
            full_path = os.path.join(cogs_dir, filename)
            if os.path.isfile(full_path) and filename.endswith(".py") and not filename.startswith("_"):
                await self.load_extension(f"cogs.{filename[:-3]}")

        if GUILD_ID:
            guild = discord.Object(id=GUILD_ID)
            self.tree.copy_global_to(guild=guild)
            await self.tree.sync(guild=guild)
        else:
            await self.tree.sync()


bot = FullBot()


@bot.event
async def on_ready():
    print(f"Bot is online as: {bot.user}")


@bot.tree.error
async def on_app_command_error(interaction: discord.Interaction, error: app_commands.AppCommandError):
    if isinstance(error, app_commands.CheckFailure):
        return
    if isinstance(error, app_commands.MissingPermissions):
        msg = "You do not have permission to use this command."
    elif isinstance(error, app_commands.CommandInvokeError) and isinstance(
        error.original, discord.app_commands.MissingPermissions
    ):
        msg = "You do not have permission to use this command."
    else:
        msg = f"Something went wrong: {error}"

    if interaction.response.is_done():
        await interaction.followup.send(msg, ephemeral=True)
    else:
        await interaction.response.send_message(msg, ephemeral=True)


token = os.getenv("DISCORD_TOKEN")
if not token:
    raise RuntimeError("DISCORD_TOKEN is missing in .env or environment variables.")

bot.run(token)