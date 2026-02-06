const { ConvexHttpClient } = require("convex/browser");

const CONVEX_URL = process.env.CONVEX_URL || "https://warmhearted-squirrel-126.convex.cloud";
const convex = ConvexHttpClient.create(CONVEX_URL);

const ALL_AGENTS = ["alfred", "lucius", "nightwing", "oracle", "gordon", "robin"];

function parseMentions(content) {
  const mentions = new Set();
  
  if (/@all\b/i.test(content)) {
    ALL_AGENTS.forEach(a => mentions.add(a));
  }
  
  const agentMatch = content.match(/@([a-zA-Z]+)/g);
  if (agentMatch) {
    agentMatch.forEach(m => {
      const name = m.slice(1).toLowerCase();
      if (ALL_AGENTS.includes(name)) {
        mentions.add(name);
      }
    });
  }
  
  return Array.from(mentions);
}

async function createNotifications(content, mentionedBy, channel, channelId, messageId) {
  const mentions = parseMentions(content);
  
  if (mentions.length === 0) {
    return { created: 0, mentions: [] };
  }
  
  const result = await convex.mutation("notifications:createBulk", {
    mentions,
    mentionedBy,
    channel,
    channelId,
    messageId,
    content,
  });
  
  return {
    created: result.results.length,
    mentions,
  };
}

// CLI usage
const args = process.argv.slice(2);
if (args.length >= 2 && args[0] === "--content") {
  const content = args.slice(1).join(" ");
  const mentionedBy = process.env.MENTIONED_BY || "alfred";
  const channel = process.env.CHANNEL || "discord";
  const channelId = process.env.CHANNEL_ID || "";
  const messageId = process.env.MESSAGE_ID || "";
  
  createNotifications(content, mentionedBy, channel, channelId, messageId)
    .then(r => {
      console.log(`✅ Created ${r.created} notifications for: @${r.mentions.join(", @")}`);
      process.exit(0);
    })
    .catch(e => {
      console.error(`❌ Error: ${e.message}`);
      process.exit(1);
    });
} else {
  console.log("Usage:");
  console.log("  MENTIONED_BY=alfred CHANNEL=discord ./notify.cjs --content \"@lucius please review\"");
  console.log("");
  console.log("Environment variables:");
  console.log("  MENTIONED_BY     - Agent who mentioned (default: alfred)");
  console.log("  CHANNEL          - Channel type (discord, internal)");
  console.log("  CHANNEL_ID       - Optional channel ID");
  console.log("  MESSAGE_ID       - Optional message ID");
  console.log("");
  console.log("Mentions supported:");
  console.log("  @all           - All agents");
  console.log("  @lucius        - Specific agent");
  console.log("  @nightwing     - etc.");
}
