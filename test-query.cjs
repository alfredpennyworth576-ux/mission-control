const CONVEX_URL = "https://warmhearted-squirrel-126.convex.cloud";

async function convexQuery(path, args = {}) {
  const response = await fetch(CONVEX_URL + "/api/query", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, args })
  });
  const data = await response.json();
  console.log("Response:", JSON.stringify(data).substring(0, 500));
  return data.value;
}

async function main() {
  const cycleId = "jh706k2n6n3345gp5vkcf5aeed80fss6";
  const tasks = await convexQuery("tasks:listByCycle", { cycleId });
  console.log("Tasks:", tasks);
}

main().catch(e => { console.error(e); process.exit(1); });
