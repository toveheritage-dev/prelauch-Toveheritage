// =============================================================================
// Tove Heritage — PM2 Production Process Configuration
// CommonJS (.cjs) required so PM2 runs reliably alongside ESM frontend configs.
// Start with: pm2 start ecosystem.config.cjs --env production
// =============================================================================

module.exports = {
  apps: [
    {
      name: 'tove-heritage-api',
      cwd: './backend',
      script: './dist/src/server.js',

      // Single fork instance prevents duplicate in-memory rate-limit counters and
      // keeps Stellar escrow sequence tracking deterministic per Treasury account.
      instances: 1,
      exec_mode: 'fork',

      autorestart: true,
      watch: false,
      max_restarts: 10,
      min_uptime: '10s',
      restart_delay: 3000,
      max_memory_restart: '512M',

      // Graceful shutdown coordination with SIGINT/SIGTERM handlers in src/server.ts
      kill_timeout: 10000,
      listen_timeout: 8000,

      // Logs directory relative to cwd (/var/www/tove-heritage/logs/)
      out_file: '../logs/api-out.log',
      error_file: '../logs/api-error.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',

      env_production: {
        NODE_ENV: 'production',
        PORT: 5000,
      },
    },
  ],
}
