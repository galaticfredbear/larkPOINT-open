// Where LarkPoint talks to Discord and how it says who it is: shared by discord.js (posts, through webhooks) and
// inviteposts.js (whether the invite still works).
export const DISCORD_AGENT = 'DiscordBot (https://larkpointnews.com, 1.0)';   // the form Discord asks for
// A stand-in server for local tests, on this computer only. Nothing sets DISCORD_API on the live site.
export const discordApi = env => (/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(env.DISCORD_API || '') ? env.DISCORD_API : 'https://discord.com/api/v10');
