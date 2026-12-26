/** Height lines around a summit, like a hiking map, with one route to the top. Drawn once from fixed numbers. */
const RINGS = 9;
const CENTER = { x: 430, y: 250 };

function ring(i: number): string {
  const size = 34 + i * 41;
  const points = Array.from({ length: 48 }, (_, k) => {
    const a = (k / 48) * Math.PI * 2;
    const wobble = 1 + 0.11 * Math.sin(3 * a + i * 0.35) + 0.07 * Math.sin(5 * a - i * 0.6) + 0.05 * Math.cos(2 * a + 1);
    return [CENTER.x + Math.cos(a) * size * 1.28 * wobble, CENTER.y + Math.sin(a) * size * 0.86 * wobble];
  });
  const mid = (p: number[], q: number[]) => `${((p[0] + q[0]) / 2).toFixed(1)} ${((p[1] + q[1]) / 2).toFixed(1)}`;
  const at = (k: number) => points[(k + points.length) % points.length];
  return `M${mid(at(-1), at(0))}` + points.map((p, k) => `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${mid(p, at(k + 1))}`).join("") + "Z";
}

export function Contours({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 860 500" className={className} fill="none" aria-hidden preserveAspectRatio="xMidYMid slice">
      {Array.from({ length: RINGS }, (_, i) => <path key={i} d={ring(i)} className="stroke-(--contour)" strokeWidth={i % 4 === 0 ? 2 : 1} />)}
      <path d="M60 470C150 440 150 380 235 372S330 330 352 306 398 286 430 250" className="stroke-trail" strokeWidth="3" strokeDasharray="1 9" strokeLinecap="round" />
      <circle cx="430" cy="250" r="6" className="fill-trail" />
    </svg>
  );
}
