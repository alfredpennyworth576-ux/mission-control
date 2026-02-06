import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

// List all research ideas
export const list = query({
  args: { status: v.optional(v.string()) },
  handler: async (ctx, { status }) => {
    if (status) {
      return await ctx.db
        .query("researchIdeas")
        .withIndex("by_status", (q) => q.eq("status", status))
        .collect();
    }
    return await ctx.db.query("researchIdeas").collect();
  },
});

// List active ideas (not archived), sorted by votes
export const listActive = query({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("researchIdeas").collect();
    const active = all.filter(i => i.status !== "archived");
    // Sort by vote count descending
    return active.sort((a, b) => (b.voteCount || 0) - (a.voteCount || 0));
  },
});

// List ideas sorted by votes (highest first)
export const listByVotes = query({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("researchIdeas").collect();
    return all.sort((a, b) => (b.voteCount || 0) - (a.voteCount || 0));
  },
});

// Get specific idea
export const get = query({
  args: { id: v.id("researchIdeas") },
  handler: async (ctx, { id }) => {
    return await ctx.db.get(id);
  },
});

// Add a new research idea
export const add = mutation({
  args: {
    title: v.string(),
    description: v.string(),
    source: v.string(),
    sourceType: v.string(),
    tags: v.optional(v.array(v.string())),
    cycleId: v.optional(v.id("cycles")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    // Cap at 10 ideas - remove oldest/lowest voted if over limit
    const allIdeas = await ctx.db.query("researchIdeas").collect();
    const activeIdeas = allIdeas.filter(i => i.status === "idea");
    
    // Sort by voteCount (ascending), then by createdAt (ascending) for tie-breaking
    activeIdeas.sort((a, b) => {
      const voteDiff = (a.voteCount || 0) - (b.voteCount || 0);
      if (voteDiff !== 0) return voteDiff;
      return a.createdAt - b.createdAt;
    });

    // Remove excess ideas until we have room
    const MAX_IDEAS = 10;
    while (activeIdeas.length >= MAX_IDEAS) {
      const toRemove = activeIdeas.shift(); // Remove lowest voted/oldest
      if (toRemove) {
        await ctx.db.patch(toRemove._id, { status: "archived", updatedAt: now });
        await ctx.db.insert("events", {
          agentId: "system",
          type: "research_idea_archived",
          summary: `🗑️ Auto-archived old idea: "${toRemove.title}" (max ${MAX_IDEAS} ideas)`,
          payload: { ideaId: toRemove._id },
          createdAt: now,
        });
      }
    }

    const id = await ctx.db.insert("researchIdeas", {
      title: args.title,
      description: args.description,
      source: args.source,
      sourceType: args.sourceType,
      status: "idea",
      tags: args.tags,
      votes: [],
      voteCount: 0,
      cycleId: args.cycleId,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("events", {
      agentId: args.source,
      type: "research_idea_added",
      summary: `💡 New idea from ${args.source}: "${args.title}"`,
      payload: { ideaId: id, source: args.source, sourceType: args.sourceType },
      createdAt: now,
    });

    return id;
  },
});

// Vote on an idea
export const vote = mutation({
  args: {
    ideaId: v.id("researchIdeas"),
    agentId: v.string(),
  },
  handler: async (ctx, { ideaId, agentId }) => {
    const idea = await ctx.db.get(ideaId);
    if (!idea) throw new Error("Idea not found");

    const votes = idea.votes || [];
    
    // Remove vote if already voted
    if (votes.includes(agentId)) {
      const updatedVotes = votes.filter(v => v !== agentId);
      await ctx.db.patch(ideaId, {
        votes: updatedVotes,
        voteCount: updatedVotes.length,
        updatedAt: Date.now(),
      });
      return { voted: false, voteCount: updatedVotes.length };
    }
    
    // Add vote
    const updatedVotes = [...votes, agentId];
    await ctx.db.patch(ideaId, {
      votes: updatedVotes,
      voteCount: updatedVotes.length,
      updatedAt: Date.now(),
    });

    await ctx.db.insert("events", {
      agentId,
      type: "research_idea_voted",
      summary: `${agentId} voted for: "${idea.title}"`,
      payload: { ideaId, voteCount: updatedVotes.length },
      createdAt: Date.now(),
    });

    return { voted: true, voteCount: updatedVotes.length };
  },
});

// Get highest voted idea (not archived, not hypothesis)
export const getTopVoted = query({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("researchIdeas").collect();
    // Filter out archived and hypothesis (already has a cycle)
    const active = all.filter(i => i.status !== "archived" && i.status !== "hypothesis");
    active.sort((a, b) => (b.voteCount || 0) - (a.voteCount || 0));
    return active[0] || null;
  },
});

// Update idea status
export const updateStatus = mutation({
  args: {
    id: v.id("researchIdeas"),
    status: v.string(),
  },
  handler: async (ctx, { id, status }) => {
    await ctx.db.patch(id, { status, updatedAt: Date.now() });
    return { updated: true };
  },
});

// Archive an idea
export const archive = mutation({
  args: { id: v.id("researchIdeas") },
  handler: async (ctx, { id }) => {
    await ctx.db.patch(id, { status: "archived", updatedAt: Date.now() });
    return { archived: true };
  },
});

// Promote idea to hypothesis (creates a new cycle)
export const promoteToHypothesis = mutation({
  args: {
    ideaId: v.id("researchIdeas"),
    cycleSlug: v.string(),
    cycleTitle: v.string(),
    rootPath: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const idea = await ctx.db.get(args.ideaId);
    if (!idea) throw new Error("Idea not found");

    // Guard: prevent duplicate slug cycles
    const existing = await ctx.db
      .query("cycles")
      .withIndex("by_slug", (q) => q.eq("slug", args.cycleSlug))
      .first();
    if (existing) throw new Error(`Cycle slug already exists: ${args.cycleSlug}`);

    const cycleId = await ctx.db.insert("cycles", {
      slug: args.cycleSlug,
      title: args.cycleTitle,
      status: "active",
      stage: "question",
      rootPath: args.rootPath,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.patch(args.ideaId, {
      status: "hypothesis",
      cycleId,
      updatedAt: now,
    });

    // Create the first executable task (do NOT make this optional)
    const taskId = await ctx.db.insert("phaseTasks", {
      cycleId,
      phase: "question",
      status: "todo",
      assignedAgentId: "lucius",
      priority: 1,
      createdAt: now,
      updatedAt: now,
      // leaseOwner, leaseExpiresAt omitted intentionally
    });

    // Event should reflect reality: UI/system created the cycle
    await ctx.db.insert("events", {
      agentId: "ui",
      type: "cycle_started",
      summary: `🧪 Promoted idea "${idea.title}" → Created cycle "${args.cycleTitle}"`,
      payload: { ideaId: args.ideaId, cycleId, taskId, slug: args.cycleSlug, title: args.cycleTitle },
      createdAt: now,
    });

    return { cycleId, taskId };
  },
});



// Delete an idea
export const remove = mutation({
  args: { id: v.id("researchIdeas") },
  handler: async (ctx, { id }) => {
    await ctx.db.delete(id);
    return { deleted: true };
  },
});

// Set cycleId for a hypothesis idea (consistency fix)
export const setCycleId = mutation({
  args: {
    id: v.id("researchIdeas"),
    cycleId: v.id("cycles"),
  },
  handler: async (ctx, { id, cycleId }) => {
    const idea = await ctx.db.get(id);
    if (!idea) throw new Error("Idea not found");
    
    await ctx.db.patch(id, { cycleId, updatedAt: Date.now() });
    return { updated: true };
  },
});

// Reset all votes (admin cleanup)
export const resetAllVotes = mutation({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("researchIdeas").collect();
    const activeIdeas = all.filter(i => i.status === "idea");
    const now = Date.now();
    
    for (const idea of activeIdeas) {
      await ctx.db.patch(idea._id, { votes: [], voteCount: 0, updatedAt: now });
    }
    
    await ctx.db.insert("events", {
      agentId: "alfred",
      type: "research_idea_votes_reset",
      summary: `🗳️ Alfred reset all votes to 0 (fresh voting cycle)`,
      payload: { count: activeIdeas.length },
      createdAt: now,
    });
    
    return { resetCount: activeIdeas.length };
  },
});
