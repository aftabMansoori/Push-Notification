const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const { createApp } = require('../src/app');

const validNotification = {
  userId: 101,
  orderId: 'ORD1001',
  event: 'ORDER_PLACED',
  channel: 'EMAIL',
  recipient: 'rahul@test.com',
  message: 'Hi Rahul, your order ORD1001 has been placed.',
};

async function startApi(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}/notifications`;

  return async (path = '', { method = 'GET', body } = {}) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined || typeof body === 'string' ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    return { status: response.status, body: await response.json() };
  };
}

async function createNotification(api, fields = {}) {
  const expected = { ...validNotification, ...fields };
  const response = await api('', { method: 'POST', body: expected });
  const { id, ...notification } = response.body;
  assert.equal(response.status, 201);
  assert.ok(id);
  const recipient = expected.recipient.trim().toLowerCase();
  assert.deepEqual(notification, { ...expected, recipient, status: 'PENDING' });
  return response.body;
}

for (const finalStatus of ['SENT', 'FAILED']) {
  test(`processing stores ${finalStatus} and rejects concurrent and later attempts`, async (t) => {
    let calls = 0;
    let releaseDelivery;
    let providerStarted;
    const deliveryGate = new Promise((resolve) => { releaseDelivery = resolve; });
    const started = new Promise((resolve) => { providerStarted = resolve; });
    const failureReason = 'Mock provider rejected delivery';
    const api = await startApi(t, {
      async sendNotification(notification) {
        calls += 1;
        providerStarted(notification);
        await deliveryGate;
        if (finalStatus === 'FAILED') throw new Error(failureReason);
      },
    });
    const created = await createNotification(api, { recipient: ' Rahul@Test.com ' });
    const processPath = `/${created.id}/process`;
    const firstAttempt = api(processPath, { method: 'POST' });

    try {
      const providerInput = await Promise.race([
        started,
        firstAttempt.then(() => assert.fail('Processing ended before calling the provider')),
      ]);
      assert.deepEqual(providerInput, { ...created, status: 'PROCESSING' });
      const duringDelivery = await api('?status=PROCESSING');
      assert.equal(duringDelivery.status, 200);
      assert.deepEqual(duringDelivery.body.items, [{ ...created, status: 'PROCESSING' }]);

      const concurrentAttempt = await api(processPath, { method: 'POST' });
      assert.equal(concurrentAttempt.status, 409);
      assert.ok(concurrentAttempt.body.error);
      assert.equal(calls, 1);
    } finally {
      releaseDelivery();
    }

    const expected = { ...created, status: finalStatus };
    if (finalStatus === 'FAILED') expected.failureReason = failureReason;
    const processed = await firstAttempt;
    assert.deepEqual(processed, { status: 200, body: expected });

    const laterAttempt = await api(processPath, { method: 'POST' });
    assert.equal(laterAttempt.status, 409);
    assert.ok(laterAttempt.body.error);
    assert.equal(calls, 1);

    const stored = await api(`?status=${finalStatus}`);
    assert.deepEqual(stored, {
      status: 200,
      body: { items: [expected], page: 1, limit: 20, total: 1 },
    });
  });
}

test('create rejects malformed input and incorrect order or recipient references', async (t) => {
  const api = await startApi(t);
  const invalid = [
    [{ userId: '101' }, 400],
    [{ orderId: ' ' }, 400],
    [{ event: 'order_placed' }, 400],
    [{ channel: 'PUSH' }, 400],
    [{ message: '   ' }, 400],
    [{ recipient: 'other@test.com' }, 400],
    [{ channel: 'SMS', recipient: '+919876543210' }, 400],
    [{ orderId: 'ORD1002' }, 400],
    [{ userId: 999 }, 404],
    [{ orderId: 'unknown' }, 404],
  ];
  for (const [changes, status] of invalid) {
    const response = await api('', { method: 'POST', body: { ...validNotification, ...changes } });
    assert.equal(response.status, status, JSON.stringify(changes));
    assert.ok(response.body.error);
  }
  const malformed = await api('', { method: 'POST', body: '{' });
  assert.deepEqual(malformed, { status: 400, body: { error: 'Invalid JSON body' } });
  assert.equal((await api()).body.total, 0);
});

test('processing returns 404 for an unknown ID', async (t) => {
  const api = await startApi(t);
  const response = await api('/unknown/process', { method: 'POST' });
  assert.deepEqual(response, { status: 404, body: { error: 'Notification not found' } });
});

test('list combines filters and paginates newest first with a matching total', async (t) => {
  const api = await startApi(t);
  const first = await createNotification(api);
  const newest = await createNotification(api);
  const sent = await createNotification(api);
  const processed = await api(`/${sent.id}/process`, { method: 'POST' });
  assert.equal(processed.body.status, 'SENT');
  await createNotification(api, { channel: 'SMS', event: 'ORDER_SHIPPED', recipient: ' 9876543210 ' });
  await createNotification(api, { channel: 'WHATSAPP', event: 'ORDER_DELIVERED', recipient: '9876543210' });
  await createNotification(api, { userId: 102, orderId: 'ORD1002', recipient: 'amit@test.com' });
  assert.notEqual(first.id, newest.id);

  const query = '?userId=101&channel=EMAIL&status=PENDING&limit=1';
  for (const [suffix, page, items] of [['', 1, [newest]], ['&page=2', 2, [first]], ['&page=3', 3, []]]) {
    assert.deepEqual(await api(`${query}${suffix}`), {
      status: 200,
      body: { items, page, limit: 1, total: 2 },
    });
  }
  assert.deepEqual(await api('?userId=999'), {
    status: 200,
    body: { items: [], page: 1, limit: 20, total: 0 },
  });
});

test('list rejects invalid filters and pagination values', async (t) => {
  const api = await startApi(t);
  for (const query of ['userId=abc', 'channel=email', 'status=UNKNOWN', 'page=0', 'page=1.5', 'limit=101', 'limit=1&limit=2']) {
    const response = await api(`?${query}`);
    assert.equal(response.status, 400, query);
    assert.ok(response.body.error);
  }
});
