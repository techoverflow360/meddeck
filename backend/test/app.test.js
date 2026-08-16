import assert from "node:assert/strict";
import test from "node:test";

process.env.FRONTEND_ORIGINS = "http://127.0.0.1:4173";
const { createApp, createAuthRateLimiter } = await import("../src/app.js");

function testResponse() {
  return {
    headers: new Map(),
    statusCode: null,
    payload: null,
    setHeader(name, value) {
      this.headers.set(String(name).toLowerCase(), String(value));
    },
    status(value) {
      this.statusCode = value;
      return this;
    },
    json(value) {
      this.payload = value;
      return this;
    },
  };
}

async function withServer(testContext, run) {
  const server = createApp().listen(0, "127.0.0.1");
  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
  } catch (error) {
    if (error?.code === "EPERM") {
      testContext.skip("This environment does not permit local TCP listeners.");
      server.close();
      return;
    }
    throw error;
  }
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("root endpoint and security headers work without a database connection", async (testContext) => {
  await withServer(testContext, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(await response.json(), { ok: true, name: "MedDeck API", health: "/api/health" });
  });
});

test("CORS accepts only a configured frontend origin", async (testContext) => {
  await withServer(testContext, async (baseUrl) => {
    const allowed = await fetch(`${baseUrl}/`, { headers: { Origin: "http://127.0.0.1:4173" } });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("access-control-allow-origin"), "http://127.0.0.1:4173");

    const blocked = await fetch(`${baseUrl}/`, { headers: { Origin: "https://untrusted.example" } });
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).code, "ORIGIN_NOT_ALLOWED");
  });
});

test("API methods and invalid JSON return clear errors before database access", async (testContext) => {
  await withServer(testContext, async (baseUrl) => {
    const methodResponse = await fetch(`${baseUrl}/api/auth/login`);
    assert.equal(methodResponse.status, 405);
    assert.equal((await methodResponse.json()).code, "METHOD_NOT_ALLOWED");

    const jsonResponse = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://127.0.0.1:4173",
      },
      body: "{broken",
    });
    assert.equal(jsonResponse.status, 400);
    assert.equal((await jsonResponse.json()).code, "INVALID_JSON");
  });
});

test("authentication rate-limit storage is bounded and expired entries are removed", () => {
  let timestamp = 1_000;
  const limiter = createAuthRateLimiter({
    entryLimit: 1,
    limit: 20,
    windowMs: 1_000,
    cleanupIntervalMs: 100,
    now: () => timestamp,
  });

  let firstPassed = false;
  limiter(
    { method: "POST", ip: "192.0.2.1", path: "/login" },
    testResponse(),
    () => { firstPassed = true; },
  );
  assert.equal(firstPassed, true);

  const fullResponse = testResponse();
  limiter(
    { method: "POST", ip: "192.0.2.2", path: "/login" },
    fullResponse,
    () => {},
  );
  assert.equal(fullResponse.statusCode, 429);
  assert.equal(fullResponse.payload.code, "RATE_LIMITED");

  timestamp = 2_100;
  let afterExpiryPassed = false;
  limiter(
    { method: "POST", ip: "192.0.2.2", path: "/login" },
    testResponse(),
    () => { afterExpiryPassed = true; },
  );
  assert.equal(afterExpiryPassed, true);
});
