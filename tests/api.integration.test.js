import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const API = process.env.API_BASE_URL;
const TOKEN = process.env.API_TOKEN;
const H = {
  'content-type': 'application/json',
  Authorization: `Bearer ${TOKEN}`,
};

async function waitForUser(email) {
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`${API}/users?email=${encodeURIComponent(email)}`, { headers: H });
    if (r.status === 200) return r.json();
    await new Promise((res) => setTimeout(res, 300));
  }
  throw new Error('user not visible in GSI');
}

describe('HTTP API + DynamoDB integration', () => {
  const suffix = Date.now();
  const orgId = `org-${suffix}`;
  const userId = `user-${suffix}`;
  const email = `oleg.${suffix}@example.com`;

  it('rejects unauthenticated request with 401', async () => {
    const res = await fetch(`${API}/organizations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orgId, name: 'Test Org' }),
    });
    assert.equal(res.status, 401);
  });

  it('creates organization, creates user, finds user via GSI with retries, and blocks duplicate email', async () => {
    const orgRes = await fetch(`${API}/organizations`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ orgId, name: `Org ${suffix}`, description: 'Integration test' }),
    });
    assert.equal(orgRes.status, 201);

    const userRes = await fetch(`${API}/organizations/${orgId}/users`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ userId, name: 'Oleg', email }),
    });
    assert.equal(userRes.status, 201);

    const found = await waitForUser(email);
    assert.equal(found.orgId, orgId);
    assert.equal(found.userId, userId);
    assert.equal(found.email, email);

    const dupRes = await fetch(`${API}/organizations/${orgId}/users`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ userId: `${userId}-2`, name: 'Clone', email }),
    });
    assert.equal(dupRes.status, 409);
  });
});