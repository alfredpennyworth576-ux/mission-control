const convex = require("convex");
const fs = require("fs");

// Read the URL from .env.local
const envContent = fs.readFileSync(".env.local", "utf8");
const urlMatch = envContent.match(/NEXT_PUBLIC_CONVEX_URL=([^\n]+)/);
const convexUrl = urlMatch ? urlMatch[1] : "https://veracious-chihuahua-761.convex.cloud";

console.log("Using URL:", convexUrl);

// Check what's available in convex package
console.log("Convex exports:", Object.keys(convex));

// Try to find ConvexHttpClient
const pkg = require("convex/package.json");
console.log("Convex version:", pkg.version);
