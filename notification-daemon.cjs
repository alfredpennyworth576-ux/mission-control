#!/usr/bin/env node
/**
 * Notification Daemon
 * 
 * Polls Convex every 2 seconds for undelivered notifications.
 * Delivers to agent sessions via OpenClaw.
 * 
 * Usage: 
 *   pm2 start notification-daemon.cjs --name "notification-daemon"
 *   pm2 logs notification-daemon
 *   pm2 stop notification-daemon
 */

const { ConvexHttpClient } = require("convex/browser");
const https = require("https");
const WebSocket = require("ws");
const http = require("http");

// Configuration
const CONVEX_URL = process.env.CONVEX_URL || "https://warmhearted-squirrel-126.convex.cloud";
const POLL_INTERVAL_MS = 2000;
const OPENCLAW_WS_URL = process.env.OPENCLAW_WS_URL || "ws://127.0.0.1:18789";
const SESSION_TOKEN = process.env.SESSION_TOKEN || "default";

// Agent session mappings
const AGENT_SESSIONS = {
  "alfred": "main",
  "lucius": "isolated:lucius",
  "nightwing": "isolated:nightwing",
  "oracle": "isolated:oracle",
  "gordon": "isolated:gordon",
  "robin": "isolated:robin",
};

const ALL_AGENTS = Object.keys(AGENT_SESSIONS);

// Create Convex client
const convex = ConvexHttpClient.create(CONVEX_URL);

// Parse @mentions from content
function parseMentions(content) {
  const mentions = new Set();
  
  // Match @all
  if (/@all\b/i.test(content)) {
    ALL_AGENTS.forEach(a => mentions.add(a));
  }
  
  // Match @AgentName patterns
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

// Send notification to agent session via OpenClaw
async function sendToSession(sessionKey, content) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      action: "send",
      sessionKey,
      message: content,
    });
    
    const ws = new WebSocket(OPENCLAW_WS_URL);
    let response = null;
    let resolved = false;
    
    const cleanup = () => {
      resolved = true;
      ws.close();
    };
    
    ws.on("open", () => {
      ws.send(`token:${SESSION_TOKEN}\n${payload}`);
    });
    
    ws.on("message", (data) => {
      try {
        response = JSON.parse(data.toString());
        cleanup();
        resolve(response);
      } catch (e) {
        // Not JSON, might be acknowledgment
        cleanup();
        resolve({ ok: true });
      }
    });
    
    ws.on("error", (err) => {
      cleanup();
      reject(err);
    });
    
    ws.on("close", () => {
      if (!resolved) {
        reject(new Error("Connection closed"));
      }
    });
    
    // Timeout
    setTimeout(() => {
      if (!resolved) {
        cleanup();
        reject(new Error("Timeout"));
      }
    }, 5000);
  });
}

// Process a single notification
async function processNotification(notification) {
  const { _id, mentionedAgentId, content } = notification;
  
  const sessionKey = AGENT_SESSIONS[mentionedAgentId];
  if (!sessionKey) {
    console.error(`Unknown agent: ${mentionedAgentId}`);
    // Mark as delivered anyway to avoid stuck notifications
    await convex.mutation("notifications:markDelivered", { id: _id });
    return { success: false, error: "Unknown agent" };
  }
  
  try {
    await sendToSession(sessionKey, content);
    await convex.mutation("notifications:markDelivered", { id: _id });
    console.log(`✅ Delivered to @${mentionedAgentId}`);
    return { success: true };
  } catch (e) {
    console.error(`❌ Failed to deliver to @${mentionedAgentId}: ${e.message}`);
    return { success: false, error: e.message };
  }
}

// Main polling loop
async function poll() {
  try {
    const pending = await convex.query("notifications:getAllPending");
    
    if (pending.length > 0) {
      console.log(`📬 Processing ${pending.length} notifications...`);
      
      for (const notification of pending) {
        await processNotification(notification);
      }
    }
  } catch (e) {
    console.error(`Poll error: ${e.message}`);
  }
}

// Start the daemon
console.log("🔔 Notification Daemon starting...");
console.log(`   Convex URL: ${CONVEX_URL}`);
console.log(`   Poll interval: ${POLL_INTERVAL_MS}ms`);

setInterval(poll, POLL_INTERVAL_MS);

poll().then(() => {
  console.log("🔔 Notification Daemon running. Press Ctrl+C to stop.");
});

// Graceful shutdown
process.on("SIGINT", () => {
  console.log("\n🔔 Shutting down notification daemon...");
  process.exit(0);
});

process.on("SIGTERM", () => {
  console.log("\n🔔 Shutting down notification daemon...");
  process.exit(0);
});
