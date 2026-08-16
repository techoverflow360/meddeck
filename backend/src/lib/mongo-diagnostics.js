function collectSignals(error) {
  const queue = [error];
  const visited = new Set();
  const codes = new Set();
  const names = [];
  const messages = [];

  while (queue.length && visited.size < 40) {
    const value = queue.shift();
    if (typeof value === "string") {
      messages.push(value);
      continue;
    }
    if (!value || (typeof value !== "object" && typeof value !== "function") || visited.has(value)) continue;
    visited.add(value);
    if (value.code !== undefined) codes.add(String(value.code));
    if (value.codeName !== undefined) codes.add(String(value.codeName));
    if (value.name) names.push(String(value.name));
    if (value.message) messages.push(String(value.message));
    if (value.cause) queue.push(value.cause);
    if (value.reason) queue.push(value.reason);
    if (value.error) queue.push(value.error);
    if (value.lastError) queue.push(value.lastError);
    if (value.innerError) queue.push(value.innerError);
    if (Array.isArray(value.errors)) queue.push(...value.errors);
    if (value instanceof Map) queue.push(...value.values());
    if (value.servers instanceof Map) {
      for (const server of value.servers.values()) queue.push(server?.error || server);
    }
  }

  return { codes, text: [...names, ...messages].join(" ") };
}

export function safeMongoErrorDetails(error) {
  const queue = [error];
  const visited = new Set();
  const details = [];
  while (queue.length && visited.size < 40) {
    const value = queue.shift();
    if (!value || (typeof value !== "object" && typeof value !== "function") || visited.has(value)) continue;
    visited.add(value);
    const detail = {
      name: typeof value.name === "string" ? value.name : undefined,
      code: value.code === undefined ? undefined : String(value.code),
      codeName: value.codeName === undefined ? undefined : String(value.codeName),
      syscall: typeof value.syscall === "string" ? value.syscall : undefined,
    };
    if (Object.values(detail).some(Boolean)) details.push(detail);
    if (value.cause) queue.push(value.cause);
    if (value.reason) queue.push(value.reason);
    if (value.error) queue.push(value.error);
    if (value.lastError) queue.push(value.lastError);
    if (value.innerError) queue.push(value.innerError);
    if (Array.isArray(value.errors)) queue.push(...value.errors);
    if (value instanceof Map) queue.push(...value.values());
    if (value.servers instanceof Map) {
      for (const server of value.servers.values()) queue.push(server?.error || server);
    }
  }
  return details.filter((detail, index, all) => (
    all.findIndex((candidate) => JSON.stringify(candidate) === JSON.stringify(detail)) === index
  ));
}

export function mongoStartupDiagnostic(error) {
  const message = typeof error?.message === "string" ? error.message : "";
  if (/^(Missing required server environment variable|MONGODB_URI must|MONGODB_DATABASE must|AUTH_PASSWORD_PEPPER must|SESSION_TTL_DAYS must|PORT must|TRUST_PROXY_HOPS must|FRONTEND_ORIGINS must)/.test(message)) {
    return { code: "DATABASE_CONFIGURATION_ERROR", message };
  }
  if (error?.code === "DATABASE_SCHEMA_INVALID") {
    return {
      code: "DATABASE_SCHEMA_INVALID",
      message: "Atlas connected, but the MedDeck collections or indexes could not be verified.",
    };
  }

  const { codes, text } = collectSignals(error);
  if (codes.has("13") || codes.has("Unauthorized") || /not authorized|unauthorized/i.test(text)) {
    return {
      code: "ATLAS_PERMISSION_DENIED",
      message: "Atlas connected, but the database user cannot create or verify the MedDeck collections and indexes.",
    };
  }
  if (
    codes.has("18")
    || codes.has("8000")
    || codes.has("AuthenticationFailed")
    || /authentication failed|bad auth|auth failed/i.test(text)
  ) {
    return {
      code: "ATLAS_AUTHENTICATION_FAILED",
      message: "Atlas rejected the database username or password. Verify the Atlas database user and update MONGODB_URI.",
    };
  }
  if (/querySrv|ENOTFOUND|EAI_AGAIN|DNSHostNotFound/i.test(text)) {
    return {
      code: "ATLAS_DNS_ERROR",
      message: "The Atlas SRV address could not be resolved. Check internet/DNS access, or use Atlas's standard non-SRV driver connection string.",
    };
  }
  if (codes.has("ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR") || /tlsv1 alert internal error|certificate|SSL|TLS/i.test(text)) {
    return {
      code: "ATLAS_TLS_ERROR",
      message: "A secure connection to Atlas could not be completed. First add this backend computer's current public IP in Atlas Network Access; then check cluster status and any VPN, proxy, firewall, or TLS inspection.",
    };
  }
  if (
    ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ETIMEOUT", "EHOSTUNREACH", "ENETUNREACH"]
      .some((code) => codes.has(code))
    || /MongoServerSelectionError|MongoNetworkError|server selection timed out|connection (?:closed|reset)/i.test(text)
  ) {
    return {
      code: "ATLAS_UNREACHABLE",
      message: "Atlas could not be reached. Add this backend computer's current public IP in Atlas Network Access, confirm the cluster is running, and allow outbound MongoDB traffic.",
    };
  }
  if (/MongoServerError/i.test(text)) {
    return {
      code: "ATLAS_DATABASE_ERROR",
      message: "Atlas returned a database error. Review the safe driver code shown by npm run diagnose:atlas and verify the database user's role.",
    };
  }
  if (/Mongo(?:API|InvalidArgument|Parse|Runtime|UnexpectedServerResponse)Error/i.test(text)) {
    return {
      code: "ATLAS_DRIVER_ERROR",
      message: "The MongoDB driver rejected the connection or operation settings. Review the safe driver details shown by npm run diagnose:atlas.",
    };
  }
  return {
    code: "ATLAS_STARTUP_FAILED",
    message: "MongoDB Atlas could not be reached or prepared. Run npm run diagnose:atlas for a safe connection report.",
  };
}
