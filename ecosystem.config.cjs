module.exports = {
  apps: [
    {
      name: "notification-daemon",
      script: "./notification-daemon.cjs",
      cwd: "/home/ubuntu/mission-control",
      env: {
        NODE_ENV: "production",
        CONVEX_URL: "https://warmhearted-squirrel-126.convex.cloud",
        OPENCLAW_WS_URL: "ws://127.0.0.1:18789",
        SESSION_TOKEN: "default",
      },
      instances: 1,
      autorestart: true,
      watch: false,
      max_restarts: 10,
      min_uptime: "10s",
      restart_delay: 1000,
    },
  ],
};
