export function day(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export function local(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}
export function shift(s: string, n: number) {
  const d = local(s);
  d.setDate(d.getDate() + n);
  return day(d);
}
export function monday(s = day()) {
  return shift(s, -((local(s).getDay() + 6) % 7));
}
export function week(s: string) {
  return Array.from({ length: 7 }, (_, i) => shift(s, i));
}
export const short = (s: string) => s.slice(5).replace("-", "/");
export const weekdays = [
  "周一",
  "周二",
  "周三",
  "周四",
  "周五",
  "周六",
  "周日",
];
