const { ConvexHttpClient } = require('./node_modules/convex/browser-bundle.js');
const client = new ConvexHttpClient('https://veracious-chihuahua-761.convex.cloud');

async function main() {
  try {
    const tasks = await client.query('tasks:listOpenByAssignee', { assignedAgentId: 'nightwing' });
    console.log(JSON.stringify(tasks, null, 2));
  } catch (error) {
    console.error('Error:', error.message);
  }
}

main();
