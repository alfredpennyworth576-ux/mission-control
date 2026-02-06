const CONVEX_URL = "https://warmhearted-squirrel-126.convex.cloud";

async function convexQuery(path, args = {}) {
  const response = await fetch(CONVEX_URL + "/api/query", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, args })
  });
  const data = await response.json();
  return data.value;
}

async function convexMutation(path, args = {}) {
  const response = await fetch(CONVEX_URL + "/api/mutation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, args })
  });
  const data = await response.json();
  return data.value;
}

async function archiveTasks() {
  const cycleId = "jh706k2n6n3345gp5vkcf5aeed80fss6";
  const tasks = await convexQuery("tasks:listByCycle", { cycleId });
  console.log("Found", tasks.length, "tasks");
  
  for (const task of tasks) {
    await convexMutation("events:append", {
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
