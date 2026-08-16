const LAST_STUDY_ROUTE_KEY = "meddeck:lastStudyRoute";

function normalizedStudyRoute(value) {
  let route = String(value || "").trim();
  if (route.startsWith("#")) route = route.slice(1);
  if (!route.startsWith("/study")) return "";
  return route;
}

export function readLastStudyRoute() {
  try {
    return normalizedStudyRoute(window.localStorage.getItem(LAST_STUDY_ROUTE_KEY));
  } catch {
    return "";
  }
}

export function writeLastStudyRoute(route) {
  const normalized = normalizedStudyRoute(route);
  if (!normalized) return;
  try {
    window.localStorage.setItem(LAST_STUDY_ROUTE_KEY, normalized);
  } catch {
    // The study session still works when browser preferences cannot be written.
  }
}
