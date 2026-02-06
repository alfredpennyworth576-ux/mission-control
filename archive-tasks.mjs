import { ConvexHttpClient } from "convex/browser";

const convex = ConvexHttpClient.create("https://warmhearted-squirrel-126.convex.cloud");

async function archiveTasks() {
  const cycleId = "jh706k2n6n3345gp5vkcf5aeed80fss6";
  const tasks = await convex.query("tasks:listByCycle", { cycleId });
  console.log("Found", tasks.length, "tasks");
  
  for (const task of tasks) {
    await convex.mutation("events:append", {
      taskId: task._id,
      status: "done",
      agentId: "alfred",
      summary: "Archived - cleanup"
    });
    console.log("Archived:", task.phase, task._id);
  }
  console.log("Done!");
}

archiveTasks().catch(e => { console.error(e); process.exit(1); });
