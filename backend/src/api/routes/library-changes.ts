import { randomUUID } from 'node:crypto';
import { libraryCursorSchema } from '@tcg/api-types';
import * as Effect from 'effect/Effect';
import type { Express } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { operation, serve } from '../../utils/service-runtime';
import { requireAuth, type AuthRequest } from '../middleware/auth';

interface Channel {
  cursor: string;
  waiting: Set<() => void>;
  expiry?: NodeJS.Timeout;
}

// Signals are scoped to one server instance. Clients still re-read periodically
// to cover writes through other replicas, jobs and disconnected writers.
export function registerLibraryChanges(app: Express) {
  const channels = new Map<string, Channel>();
  let waiting = 0;
  function expire(user: string, channel: Channel) {
    clearTimeout(channel.expiry);
    if (!channel.waiting.size) {
      channel.expiry = setTimeout(() => channels.delete(user), 120_000);
      channel.expiry.unref();
    }
  }

  app.use((req, res, next) => {
    if (/^(POST|PATCH|PUT|DELETE)$/.test(req.method) &&
        /^\/(collections|wishlists|users\/me|backups|finance|sealed|decks|trades|scan-sessions)(\/|$)/.test(req.path)) {
      res.once('finish', () => {
        const user = (req as AuthRequest).user?.id;
        if (!user || res.statusCode < 200 || res.statusCode >= 300) return;
        const channel = channels.get(user);
        if (!channel) return;
        channel.cursor = randomUUID();
        for (const notify of channel.waiting) notify();
      });
    }
    next();
  });

  app.get('/users/me/library-changes', requireAuth, asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const user = (req as AuthRequest).user?.id;
    if (!user) { res.status(401).end(); return; }
    const since = libraryCursorSchema.optional().safeParse(req.query.since);
    if (!since.success) { res.status(400).json({ message: 'Invalid cursor' }); return; }
    const channel: Channel = channels.get(user) ?? { cursor: randomUUID(), waiting: new Set() };
    if ((!channels.has(user) && channels.size >= 4096) || waiting >= 2048 || channel.waiting.size >= 8) {
      res.set('Retry-After', '30').status(429).end();
      return;
    }
    channels.set(user, channel);
    expire(user, channel);
    await serve(req, res, operation(signal => new Promise<string>(resolve => {
      // Compare and subscribe synchronously so a write cannot fall in between.
      if (signal.aborted || since.data !== channel.cursor) { resolve(channel.cursor); return; }
      clearTimeout(channel.expiry);
      const finish = () => {
        if (!channel.waiting.delete(finish)) return;
        waiting--;
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        expire(user, channel);
        resolve(channel.cursor);
      };
      const timer = setTimeout(finish, 20_000);
      channel.waiting.add(finish);
      waiting++;
      signal.addEventListener('abort', finish, { once: true });
    })).pipe(Effect.tap(cursor => Effect.sync(() => { res.json({ cursor }); }))));
  }));
}
