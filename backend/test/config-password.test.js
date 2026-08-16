import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { ensureAtlasAppName, environmentValueFromLine } from "../scripts/atlas-uri-tools.js";

process.env.AUTH_PASSWORD_PEPPER = "test-only-password-pepper-with-more-than-32-bytes";

const {
  databaseConfig,
  frontendOrigins,
  passwordPepper,
  serverHost,
  serverPort,
  sessionDays,
  trustProxySetting,
} = await import("../src/lib/config.js");
const { hashPassword, validatePassword, verifyPassword } = await import("../src/lib/password.js");

function withEnvironment(changes, callback) {
  const previous = new Map(Object.keys(changes).map((name) => [name, process.env[name]]));
  try {
    for (const [name, value] of Object.entries(changes)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    return callback();
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

function runtimeConfig(nodeEnvironment) {
  const moduleUrl = new URL("../src/lib/config.js", import.meta.url).href;
  const script = [
    `const config = await import(${JSON.stringify(moduleUrl)});`,
    "console.log(JSON.stringify({ cookie: config.SESSION_COOKIE, secure: config.SESSION_COOKIE_SECURE, trustProxy: config.trustProxySetting() }));",
  ].join("\n");
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
    encoding: "utf8",
    env: {
      ...process.env,
      NODE_ENV: nodeEnvironment,
      VERCEL_ENV: "",
      TRUST_PROXY_HOPS: "",
    },
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout.trim());
}

test("passwords require at least five characters", () => {
  assert.equal(validatePassword("1234"), "Password must contain at least 5 characters.");
  assert.equal(validatePassword("12345"), null);
});

test("password hashes preserve the existing scrypt format", async () => {
  const hash = await hashPassword("valid-password");
  assert.match(hash, /^scrypt\$1\$32768\$8\$1\$/);
  assert.equal(await verifyPassword("valid-password", hash), true);
  assert.equal(await verifyPassword("wrong-password", hash), false);
});

test("server settings have simple local defaults and exact frontend origins", () => {
  withEnvironment({
    PORT: undefined,
    HOST: undefined,
    FRONTEND_ORIGINS: "http://127.0.0.1:4173,https://study.example.com",
    SESSION_TTL_DAYS: undefined,
    TRUST_PROXY_HOPS: undefined,
  }, () => {
    assert.equal(serverPort(), 5001);
    assert.equal(serverHost(), "0.0.0.0");
    assert.equal(sessionDays(), 30);
    assert.equal(trustProxySetting(), false);
    assert.deepEqual([...frontendOrigins()], ["http://127.0.0.1:4173", "https://study.example.com"]);
  });
});

test("server settings reject unsafe boundary values", () => {
  withEnvironment({ PORT: "0" }, () => assert.throws(serverPort, /between 1 and 65535/));
  withEnvironment({ PORT: "65536" }, () => assert.throws(serverPort, /between 1 and 65535/));
  withEnvironment({ SESSION_TTL_DAYS: "0" }, () => assert.throws(sessionDays, /between 1 and 365/));
  withEnvironment({ SESSION_TTL_DAYS: "366" }, () => assert.throws(sessionDays, /between 1 and 365/));
  withEnvironment({ TRUST_PROXY_HOPS: "6" }, () => assert.throws(trustProxySetting, /between 0 and 5/));
  withEnvironment({ FRONTEND_ORIGINS: "https://study.example.com/path" }, () => (
    assert.throws(frontendOrigins, /without paths or query strings/)
  ));
});

test("database secrets remain server-only validated settings", () => {
  withEnvironment({
    MONGODB_URI: "mongodb+srv://test-user:test-password@cluster.example.mongodb.net/",
    MONGODB_DATABASE: "meddeck_test",
    AUTH_PASSWORD_PEPPER: "test-only-password-pepper-with-more-than-32-bytes",
  }, () => {
    assert.deepEqual(databaseConfig(), {
      uri: "mongodb+srv://test-user:test-password@cluster.example.mongodb.net/",
      databaseName: "meddeck_test",
    });
    assert.equal(passwordPepper(), "test-only-password-pepper-with-more-than-32-bytes");
  });
  withEnvironment({ MONGODB_URI: "https://example.com" }, () => (
    assert.throws(databaseConfig, /must be a MongoDB connection string/)
  ));
  withEnvironment({ MONGODB_URI: "mongodb+srv://test-user:test-password@cluster.example.mongodb.net/?appName=" }, () => (
    assert.throws(databaseConfig, /must not contain an empty connection option/)
  ));
  withEnvironment({ AUTH_PASSWORD_PEPPER: "too-short" }, () => (
    assert.throws(passwordPepper, /at least 32 bytes/)
  ));
});

test("Atlas credential updates preserve every URI query parameter", () => {
  const source = "MONGODB_URI=mongodb+srv://old-user:old-password@cluster.example.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0";
  const uri = new URL(environmentValueFromLine(source));
  uri.username = "new-user";
  uri.password = "new-password";
  ensureAtlasAppName(uri);

  assert.equal(decodeURIComponent(uri.username), "new-user");
  assert.equal(decodeURIComponent(uri.password), "new-password");
  assert.equal(uri.searchParams.get("retryWrites"), "true");
  assert.equal(uri.searchParams.get("w"), "majority");
  assert.equal(uri.searchParams.get("appName"), "Cluster0");
});

test("cookie and proxy defaults are safe in production and usable locally", () => {
  assert.deepEqual(runtimeConfig("development"), {
    cookie: "meddeck_session",
    secure: false,
    trustProxy: false,
  });
  assert.deepEqual(runtimeConfig("production"), {
    cookie: "__Host-meddeck_session",
    secure: true,
    trustProxy: 1,
  });
});
