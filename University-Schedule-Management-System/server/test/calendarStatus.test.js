import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import calendarRoutes from '../src/routes/calendar.js';
import { User } from '../src/models/User.js';

const userId = '1'.repeat(24);
let server;
let url;

async function requestStatus(token) {
  return fetch(`${url}/api/calendar/status`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
}

describe('Calendar connection status', () => {
  beforeEach(async () => {
    const app = express();
    app.use('/api/calendar', calendarRoutes);
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    url = `http://127.0.0.1:${server.address().port}`;
  });

  afterEach(async () => {
    mock.restoreAll();
    if (server?.listening) await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it('returns persisted provider states only to authenticated students', async () => {
    mock.method(User, 'findById', () => ({
      select: async () => ({
        role: 'normal-student',
        calendarConnections: { google: true, outlook: false }
      })
    }));
    const token = jwt.sign({ id: userId }, process.env.JWT_SECRET || 'supersecretkey123');
    const response = await requestStatus(token);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { connections: { google: true, outlook: false } });
  });

  it('rejects unauthenticated and non-student status requests', async () => {
    const unauthenticated = await requestStatus();
    assert.equal(unauthenticated.status, 401);

    mock.method(User, 'findById', () => ({
      select: async () => ({ role: 'advisor', calendarConnections: { google: true, outlook: true } })
    }));
    const token = jwt.sign({ id: userId }, process.env.JWT_SECRET || 'supersecretkey123');
    const forbidden = await requestStatus(token);

    assert.equal(forbidden.status, 403);
  });
});
