// Dartboard geometry in millimetres from the bull, shared by the page and the server.
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
export const RINGS = [6.35, 15.9, 99, 107, 162, 170];
export const HALF = 212;      // the square photo covers this many mm each side of the bull
export const SLACK = 4;       // allowance, in mm, for a tap that is slightly off
export function bed(x, y) {   // y grows downwards, as on screen
  const r = Math.hypot(x, y), n = ORDER[Math.floor(((Math.atan2(x, -y) * 180 / Math.PI + 369) % 360) / 18)];
  if (r <= RINGS[0]) return ['Bull', 50];
  if (r <= RINGS[1]) return ['25', 25];
  if (r > RINGS[5]) return ['Miss', 0];
  if (r > RINGS[4]) return ['D' + n, 2 * n];
  if (r > RINGS[2] && r <= RINGS[3]) return ['T' + n, 3 * n];
  return [String(n), n];
}
// Could these one to three marks make this score, allowing for the slack?
export function fits(marks, score) {
  let sums = new Set([0]);
  for (const [x, y] of marks) {
    const v = new Set([bed(x, y)[1]]);
    for (let a = 0; a < 16; a++) v.add(bed(x + SLACK * Math.cos(a * Math.PI / 8), y + SLACK * Math.sin(a * Math.PI / 8))[1]);
    sums = new Set([...sums].flatMap(s => [...v].map(w => s + w)));
  }
  return sums.has(score);
}
