import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { AUTH_SECRET, DATABASE_PATH, PORT } from './config.js';
import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { createMaintenanceJob } from './jobs/maintenance.js';
import { systemClock } from './lib/clock.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createAuthService } from './services/authService.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';
import { createSeatService } from './services/seatService.js';
import { createWaitlistService } from './services/waitlistService.js';

export function createTicketingServer({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway(),
  clock = systemClock,
  holdMs,
  offerMs,
  authSecret = AUTH_SECRET ?? randomBytes(32).toString('hex'),
} = {}) {
  const now = () => clock.now().getTime();
  const eventService = createEventService({ repository });
  const seatService = createSeatService({ repository });
  const waitlistService = createWaitlistService({ repository, seatService, clock, offerMs });
  const bookingService = createBookingService({ repository, paymentGateway, seatService, clock, holdMs });
  const authService = createAuthService({ repository, authSecret, now });
  const maintenanceJob = createMaintenanceJob({ repository, seatService, waitlistService, clock, holdMs });

  const router = registerApiRoutes(new Router(), {
    eventService,
    bookingService,
    waitlistService,
    authService,
    authSecret,
    now,
  });

  const server = createAppServer({ router });
  // Exposed so tests can invoke the maintenance job directly without waiting for timers.
  server.maintenanceJob = maintenanceJob;
  return server;
}

export function startServer(port = PORT, databasePath = DATABASE_PATH) {
  const repository = createSqliteRepository({ path: databasePath });
  const server = createTicketingServer({ repository });

  const timer = setInterval(() => {
    server.maintenanceJob.run().catch((err) => console.error('Maintenance job failed:', err));
  }, 30_000);
  timer.unref();

  server.on('close', () => {
    clearInterval(timer);
    repository.close();
  });

  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
    console.log(`Data is stored in ${databasePath}`);
    if (!AUTH_SECRET) console.log('AUTH_SECRET is not set: logins end when the server restarts.');
  });

  const shutDown = () => server.close(() => process.exit(0));
  process.once('SIGINT', shutDown);
  process.once('SIGTERM', shutDown);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}