import app from './app.js';
import { createServer } from 'node:http';
import { attachNotificationSocket } from './modules/notifications/notification.events.js';
import { pool } from './config/database.js';
import { env } from './config/env.js';
import { startBookingWorker } from './modules/subscriptions/booking-worker.js';
import { startBookingExpiryWorker } from './modules/service-people/booking-expiry.js';
import { startReminderWorker } from './modules/reminders/reminders.worker.js';

function start() {
  const server = createServer(app);
  attachNotificationSocket(server);

  let waitingForPort = false;
  function onListenError(error) {
    if (error.code !== 'EADDRINUSE' || env.NODE_ENV !== 'development') throw error;
    if (!waitingForPort) {
      console.warn(`Port ${env.PORT} is in use. Stop the other server to free it. Retrying every 3 seconds.`);
      waitingForPort = true;
    }
    setTimeout(() => server.listen(env.PORT), 3000);
  }

  server.on('error', onListenError);
  server.once('listening', () => {
    server.off('error', onListenError);
    console.log(`API listening at http://localhost:${env.PORT}`);

    // Only the process serving requests should run background jobs.
    startBookingWorker();
    startBookingExpiryWorker();
    startReminderWorker();
    pool.query('SELECT 1').catch((error) => {
      console.error('Could not connect to PostgreSQL:', error.message);
    });
  });
  server.listen(env.PORT);
}

start();
