export function formatMoney(dollars: number): string {
  return `${dollars < 0 ? "-" : ""}$${Math.abs(dollars).toLocaleString("en-US")}`;
}

/**
 * Money in a few characters, for a price tag's parts: in full under $10,000 ("$4,000"), then to the nearest
 * thousand ("$90k"), then in millions to one place, ties to even and with no ".0" ("$1.2M", "$2M").
 */
export function formatShortMoney(dollars: number): string {
  const sign = dollars < 0 ? "-" : "";
  const n = Math.abs(dollars);
  if (n < 10_000) return formatMoney(dollars);
  const thousands = Math.round(n / 1_000);
  if (thousands < 1_000) return `${sign}$${thousands}k`;
  const tenths = n / 100_000;
  const whole = Math.floor(tenths);
  const rounded = tenths - whole === 0.5 ? whole + (whole % 2) : Math.round(tenths);
  return `${sign}$${(rounded / 10).toString()}M`;
}
