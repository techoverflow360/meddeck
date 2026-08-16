import assert from "node:assert/strict";
import test from "node:test";

import { mongoStartupDiagnostic, safeMongoErrorDetails } from "../src/lib/mongo-diagnostics.js";

test("Mongo startup diagnostics expose safe actionable categories", () => {
  assert.equal(mongoStartupDiagnostic(Object.assign(new Error("querySrv failed"), { code: "ENOTFOUND" })).code, "ATLAS_DNS_ERROR");
  assert.equal(mongoStartupDiagnostic(Object.assign(new Error("authentication failed"), { code: 18 })).code, "ATLAS_AUTHENTICATION_FAILED");
  assert.equal(mongoStartupDiagnostic(Object.assign(new Error("Atlas rejected authentication"), { code: 8000 })).code, "ATLAS_AUTHENTICATION_FAILED");
  assert.equal(mongoStartupDiagnostic(Object.assign(new Error("not authorized"), { code: 13 })).code, "ATLAS_PERMISSION_DENIED");
  assert.equal(mongoStartupDiagnostic(Object.assign(new Error("server selection timed out"), { name: "MongoServerSelectionError" })).code, "ATLAS_UNREACHABLE");
  assert.equal(mongoStartupDiagnostic(Object.assign(new Error("tlsv1 alert internal error"), { code: "ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR" })).code, "ATLAS_TLS_ERROR");
});

test("safe Mongo details traverse topology and omit messages and addresses", () => {
  const nested = Object.assign(new Error("contains mongodb+srv://user:secret@example.invalid"), {
    code: "ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR",
    syscall: "read",
  });
  const error = Object.assign(new Error("server at private.example.invalid"), {
    name: "MongoServerSelectionError",
    reason: { servers: new Map([["private.example.invalid", { error: nested }]]) },
  });
  const serialized = JSON.stringify(safeMongoErrorDetails(error));
  assert.match(serialized, /MongoServerSelectionError/);
  assert.match(serialized, /ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR/);
  assert.doesNotMatch(serialized, /secret|private\.example|mongodb\+srv/);
});

test("Mongo diagnostics do not echo unknown raw driver messages", () => {
  const sensitive = "mongodb+srv://user:secret@example.invalid";
  const diagnostic = mongoStartupDiagnostic(new Error(sensitive));
  assert.equal(diagnostic.code, "ATLAS_STARTUP_FAILED");
  assert.doesNotMatch(diagnostic.message, /secret|mongodb\+srv/i);
});
