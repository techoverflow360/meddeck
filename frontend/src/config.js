export function formatNumber(value) {
  return new Intl.NumberFormat("en-IN").format(Number(value || 0));
}

export function percent(part, total) {
  return total ? Math.round((part / total) * 100) : 0;
}

export function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}
