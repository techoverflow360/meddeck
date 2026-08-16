export function environmentValueFromLine(line) {
  const separator = line.indexOf("=");
  return separator < 0 ? "" : line.slice(separator + 1).trim();
}

export function ensureAtlasAppName(uri, fallback = "Cluster0") {
  if (!uri.searchParams.get("appName")?.trim()) uri.searchParams.set("appName", fallback);
  return uri;
}
