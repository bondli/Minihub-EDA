// PM2 配置：在 /opt/minihub-agent 下执行 pm2 start ecosystem.config.cjs
module.exports = {
  apps: [
    {
      name: 'minihub-agent',
      cwd: __dirname,
      script: 'dist/index.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      restart_delay: 3000,
      kill_timeout: 5000,
      max_memory_restart: '512M',
      time: true,
      merge_logs: true,
      env: {
        NODE_ENV: 'production',
        PORT: '8888'
      }
    }
  ]
}
