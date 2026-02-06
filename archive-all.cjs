const https = require('https');

const CONVEX_URL = "https://veracious-chihuahua-761.convex.cloud";

async function convexQuery(path, args = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(CONVEX_URL + "/api/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" }
    }, (res) => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => {
        try {
          const result = JSON.parse(data);
          resolve(result.value);
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("error", reject);
    req.write(JSON.stringify({ path, args }));
    req.end();
  });
}

async function convexMutation(path, args = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(CONVEX_URL + "/api/mutation", {
      method: "POST",
      headers: { "Content-Type": "application/json" }
    }, (res) => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => {
        try {
          const result = JSON.parse(data);
          resolve(result.value);
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("error", reject);
    req.write(JSON.stringify({ path, args }));
    req.end();
  });
}

async function archiveTasks() {
  const cycleId = "jh706k2n6n3345gp5vkcf5aeed80fss6";
  const tasks = await convexQuery("tasks:listByCycle", { cycleId });
  console.log("Found", tasks?.length || 0, "tasks to archive");
  
  if (tasks) {
    for (const task of tasks) {
      await convexMutation("events:append", {
        taskId: task._id,
        status: "done",
        agentId: "alfred",
        summary: "Archived - cleanup"
      });
      console.log("Archived:", task.phase, task._id);
    }
  }
  console.log("Done! All tasks archived.");
}

archiveTasks().catch(e => { console.error(e); process.exit(1); });
