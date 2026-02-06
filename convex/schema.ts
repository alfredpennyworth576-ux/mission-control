import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  cycles: defineTable({
    slug: v.string(),                 // unique
    title: v.string(),
    status: v.string(),               // "active" | "paused" | "completed" | "archived"
    stage: v.optional(v.string()),    // convenience
    rootPath: v.string(),             // e.g. /home/ubuntu/clawd/research/{slug}
    repoUrl: v.optional(v.string()),  // set after git push
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_status_updated", ["status", "updatedAt"]),

  phaseTasks: defineTable({
    cycleId: v.id("cycles"),
    phase: v.string(),                // e.g. "gap" | "lit_review" | "writing" | "analysis" | "review" | "publish"
    status: v.string(),               // "todo" | "in_progress" | "done" | "blocked"
    assignedAgentId: v.optional(v.string()),

    priority: v.number(),             // 1..5
    dependsOn: v.optional(v.array(v.id("phaseTasks"))),

    // pointers to local artifacts created/used by this task
    artifactPointers: v.optional(
      v.array(
        v.object({
          kind: v.string(),           // "gap_diagnostics" | "manuscript" | "figure" | etc
          path: v.string(),           // local path under rootPath
        })
      )
    ),

    grade: v.optional(
      v.union(
        v.literal("S"),
        v.literal("A"),
        v.literal("B"),
        v.literal("C"),
        v.literal("F")
      )
    ),

    // Leasing + resiliency (NEW)
    leaseOwner: v.optional(v.string()),        // agentId who currently holds the lease
    leaseExpiresAt: v.optional(v.number()),    // unix ms; if < now, task is reclaimable
    attempts: v.optional(v.number()),          // how many times the task was taken
    lastError: v.optional(v.string()),         // last failure reason (short)

    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_cycle_phase", ["cycleId", "phase"])
    .index("by_assignee_status", ["assignedAgentId", "status"])
    .index("by_assignee_status_lease", [
      "assignedAgentId",
      "status",
      "leaseExpiresAt",
    ])
    
    .index("by_cycle_status", ["cycleId", "status"])
    // For reclaiming stuck leases and cleanup sweeps (NEW)
    .index("by_status_leaseExpiry", ["status", "leaseExpiresAt"]),

  events: defineTable({
    cycleId: v.optional(v.id("cycles")),
    taskId: v.optional(v.id("phaseTasks")),

    agentId: v.string(),
    type: v.string(),                 // "task_started" | "task_completed" | "handoff" | "artifact_created" | "error" | ...
    summary: v.string(),
    payload: v.optional(v.any()),      // flexible, do not over-type early
    createdAt: v.number(),
  })
    .index("by_cycle_time", ["cycleId", "createdAt"])
    .index("by_agent_time", ["agentId", "createdAt"])
    .index("by_task_time", ["taskId", "createdAt"]),

  metrics: defineTable({
    cycleId: v.id("cycles"),
    RS_latest: v.optional(v.number()),
    QE_latest: v.optional(v.number()),
    RS_components: v.optional(v.any()),
    QE_components: v.optional(v.any()),
    updatedAt: v.number(),
  })
    .index("by_cycle", ["cycleId"]),

  metricEvents: defineTable({
    cycleId: v.id("cycles"),
    agentId: v.string(),
    metric: v.string(),               // "RS" | "QE"
    value: v.number(),
    components: v.optional(v.any()),
    reason: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_cycle_metric_time", ["cycleId", "metric", "createdAt"])
    .index("by_agent_time", ["agentId", "createdAt"]),

  agents: defineTable({
    agentId: v.string(),              // unique stable id: "main", "lucius", "gordon"
    displayName: v.string(),
    role: v.optional(v.string()),     // "orchestrator" | "research" | ...
    status: v.string(),               // "idle" | "working" | "blocked" | "offline"
    currentCycleId: v.optional(v.id("cycles")),
    currentTaskId: v.optional(v.id("phaseTasks")),
    lastSeenAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_agentId", ["agentId"])
    .index("by_status_seen", ["status", "lastSeenAt"]),

  researchIdeas: defineTable({
    title: v.string(),
    description: v.string(),
    source: v.string(),              // "Alfred" | "Aneesh"
    sourceType: v.string(),          // "Twitter" | "Journal" | "Observation" | "Other"
    status: v.string(),               // "idea" | "hypothesis" | "archived"
    tags: v.optional(v.array(v.string())),
    votes: v.optional(v.array(v.string())),  // Agent IDs who voted
    voteCount: v.optional(v.number()),       // Cached count for sorting
    cycleId: v.optional(v.id("cycles")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_source", ["source"])
    .index("by_votes", ["voteCount"])
    .index("by_created", ["createdAt"])
    // Optional but recommended for archiving by cycle without full scan (NEW)
    .index("by_cycle_status", ["cycleId", "status"]),

  comments: defineTable({
    taskId: v.id("phaseTasks"),
    authorAgentId: v.string(),
    body: v.string(),
    createdAt: v.number(),
  }).index("by_task", ["taskId"]),

  mailbox: defineTable({
    toAgentId: v.string(),            // "main"
    fromAgentId: v.string(),          // "lucius"
    cycleId: v.optional(v.id("cycles")),
    subject: v.optional(v.string()),
    body: v.string(),
    status: v.string(),               // "new" | "claimed" | "done"
    correlationId: v.optional(v.string()), // for linking request/response
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_to_status_time", ["toAgentId", "status", "createdAt"]),

  nightfallQueue: defineTable({
    cycleSlug: v.string(),
    cycleTitle: v.string(),
    status: v.string(),               // "pending" | "completed" | "failed"
    executedAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_status", ["status"]),

  notifications: defineTable({
    mentionedAgentId: v.string(),     // "lucius", "nightwing", etc.
    mentionedBy: v.string(),          // Agent who mentioned
    channel: v.string(),              // "discord" | "internal"
    channelId: v.optional(v.string()), // Discord channel ID
    messageId: v.optional(v.string()), // Discord message ID
    content: v.string(),              // The notification content
    delivered: v.boolean(),           // false = pending
    deliveredAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_agent_delivered", ["mentionedAgentId", "delivered"])
    .index("by_pending", ["delivered", "createdAt"]),
});
