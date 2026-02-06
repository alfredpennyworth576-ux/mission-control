import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

// Create a notification
export const create = mutation({
  args: {
    mentionedAgentId: v.string(),
    mentionedBy: v.string(),
    channel: v.string(),
    channelId: v.optional(v.string()),
    messageId: v.optional(v.string()),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    
    const id = await ctx.db.insert("notifications", {
      mentionedAgentId: args.mentionedAgentId,
      mentionedBy: args.mentionedBy,
      channel: args.channel,
      channelId: args.channelId,
      messageId: args.messageId,
      content: args.content,
      delivered: false,
      createdAt: now,
    });

    await ctx.db.insert("events", {
      agentId: args.mentionedBy,
      type: "notification_sent",
      summary: `🔔 Notification to @${args.mentionedAgentId}`,
      payload: { notificationId: id, mentionedAgentId: args.mentionedAgentId },
      createdAt: now,
    });

    return { id };
  },
});

// Create notifications for multiple mentions (@all, @Vision, etc.)
export const createBulk = mutation({
  args: {
    mentions: v.array(v.string()),       // Agent IDs mentioned
    mentionedBy: v.string(),
    channel: v.string(),
    channelId: v.optional(v.string()),
    messageId: v.optional(v.string()),
    content: v.string(),
  },
  handler: async (ctx, { mentions, ...rest }) => {
    const now = Date.now();
    const results: { agentId: string; notificationId: string | null }[] = [];
    
    for (const agentId of mentions) {
      const id = await ctx.db.insert("notifications", {
        mentionedAgentId: agentId,
        mentionedBy: rest.mentionedBy,
        channel: rest.channel,
        channelId: rest.channelId,
        messageId: rest.messageId,
        content: rest.content,
        delivered: false,
        createdAt: now,
      });
      results.push({ agentId, notificationId: id });
    }

    await ctx.db.insert("events", {
      agentId: rest.mentionedBy,
      type: "notification_bulk",
      summary: `🔔 Bulk notification: ${mentions.length} agents`,
      payload: { count: mentions.length },
      createdAt: now,
    });

    return { results };
  },
});

// Get pending notifications for an agent
export const getPending = query({
  args: { agentId: v.string() },
  handler: async (ctx, { agentId }) => {
    const pending = await ctx.db
      .query("notifications")
      .withIndex("by_agent_delivered", (q) => 
        q.eq("mentionedAgentId", agentId).eq("delivered", false)
      )
      .collect();
    
    return pending.sort((a, b) => a.createdAt - b.createdAt);
  },
});

// Get all pending notifications (for daemon)
export const getAllPending = query({
  args: {},
  handler: async (ctx) => {
    const pending = await ctx.db
      .query("notifications")
      .withIndex("by_pending", (q) => q.eq("delivered", false))
      .collect();
    
    return pending.sort((a, b) => a.createdAt - b.createdAt);
  },
});

// Mark notification as delivered
export const markDelivered = mutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    await ctx.db.patch(id, {
      delivered: true,
      deliveredAt: Date.now(),
    });
    return { delivered: true };
  },
});

// Get delivery stats
export const getStats = query({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("notifications").collect();
    const pending = all.filter(n => !n.delivered);
    const delivered = all.filter(n => n.delivered);
    
    return {
      total: all.length,
      pending: pending.length,
      delivered: delivered.length,
      byAgent: Object.fromEntries(
        [...new Set(all.map(n => n.mentionedAgentId))].map(agentId => [
          agentId,
          all.filter(n => n.mentionedAgentId === agentId).length
        ])
      ),
    };
  },
});
