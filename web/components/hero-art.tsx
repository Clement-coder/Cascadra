/**
 * Isometric "cascade" artwork for the Overview hero, drawn in the app palette.
 * Six blocks stand for markets A–F: the tall origin, downstream markets
 * stepping down as risk propagates, and an unrelated market set apart.
 * Faces are flat-shaded from CSS variables, so the art follows theme + accent.
 */
const C = Math.cos(Math.PI / 6),
  S = 22,
  OX = 833,
  OY = 150;
const P = (x: number, y: number, z: number) =>
  `${(OX + (x - y) * C * S).toFixed(1)},${(OY + (x + y) * 0.5 * S - z * S).toFixed(1)}`;

type Block = {
  id: string;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  color: string;
  pixels?: [number, number][];
};

const BLOCKS: Block[] = [
  {
    id: "C",
    x: 7.0,
    y: -5.0,
    w: 2.4,
    d: 2.4,
    h: 2.4,
    color: "var(--chart)",
    pixels: [
      [0.6, 0.6],
      [1.2, 1.2],
    ],
  },
  {
    id: "F",
    x: 10.2,
    y: -7.4,
    w: 2.2,
    d: 2.2,
    h: 1.6,
    color: "var(--chart)",
    pixels: [[1.1, 0.5]],
  },
  {
    id: "B",
    x: 3.6,
    y: -2.6,
    w: 2.6,
    d: 2.6,
    h: 3.2,
    color: "var(--chart)",
    pixels: [
      [0.5, 0.5],
      [1.1, 0.5],
      [1.1, 1.1],
      [1.7, 1.7],
    ],
  },
  {
    id: "A",
    x: 0,
    y: 0,
    w: 3,
    d: 3,
    h: 4.2,
    color: "var(--orange)",
    pixels: [
      [0.5, 0.5],
      [1.1, 0.5],
      [0.5, 1.1],
      [1.7, 1.1],
      [1.7, 1.7],
      [2.3, 2.3],
    ],
  },
  { id: "E", x: 7.8, y: 1.4, w: 1.8, d: 1.8, h: 0.8, color: "var(--line-3)" },
  {
    id: "D",
    x: 3.2,
    y: 2.6,
    w: 2.4,
    d: 2.4,
    h: 2.2,
    color: "var(--chart)",
    pixels: [
      [0.6, 1.2],
      [1.2, 0.6],
    ],
  },
];

const EDGES: [string, string][] = [
  ["A", "B"],
  ["B", "C"],
  ["C", "F"],
  ["A", "D"],
];

const centre = (id: string) => {
  const b = BLOCKS.find((k) => k.id === id)!;
  return [b.x + b.w / 2, b.y + b.d / 2] as const;
};

const shade = (color: string, amount: number) =>
  `color-mix(in srgb, ${color} ${amount}%, #121416)`;

export function HeroArt() {
  // Painter's order: farther blocks (smaller x + y) first.
  const ordered = [...BLOCKS].sort((a, b) => a.x + a.y - (b.x + b.y));
  return (
    <svg
      className="hero-art"
      viewBox="0 0 1240 340"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <g className="hero-art-grid">
        {Array.from({ length: 21 }, (_, i) => i - 4).map((k) => (
          <polyline key={`x${k}`} points={`${P(k, -11, 0)} ${P(k, 7, 0)}`} />
        ))}
        {Array.from({ length: 19 }, (_, i) => i - 11).map((k) => (
          <polyline key={`y${k}`} points={`${P(-4, k, 0)} ${P(16, k, 0)}`} />
        ))}
      </g>
      <g className="hero-art-edges">
        {EDGES.map(([from, to]) => {
          const [x1, y1] = centre(from),
            [x2, y2] = centre(to);
          return (
            <polyline
              key={`${from}${to}`}
              points={`${P(x1, y1, 0)} ${P(x2, y1, 0)} ${P(x2, y2, 0)}`}
            />
          );
        })}
      </g>
      {ordered.map((b, i) => {
        const { x, y, w, d, h } = b;
        return (
          <g
            key={b.id}
            className="hero-art-block"
            style={{ animationDelay: `${i * -0.9}s` }}
          >
            <polygon
              points={`${P(x, y + d, 0)} ${P(x + w, y + d, 0)} ${P(x + w, y + d, h)} ${P(x, y + d, h)}`}
              style={{ fill: shade(b.color, 44) }}
            />
            <polygon
              points={`${P(x + w, y, 0)} ${P(x + w, y + d, 0)} ${P(x + w, y + d, h)} ${P(x + w, y, h)}`}
              style={{ fill: shade(b.color, 26) }}
            />
            <polygon
              points={`${P(x, y, h)} ${P(x + w, y, h)} ${P(x + w, y + d, h)} ${P(x, y + d, h)}`}
              style={{ fill: shade(b.color, 72) }}
            />
            {b.pixels?.map(([px, py], k) => (
              <polygon
                key={k}
                className="hero-art-pixel"
                style={{
                  fill: `color-mix(in srgb, ${b.color} 55%, #ffffff)`,
                  animationDelay: `${(i * 3 + k) * 0.7}s`,
                }}
                points={`${P(x + px, y + py, h)} ${P(x + px + 0.42, y + py, h)} ${P(x + px + 0.42, y + py + 0.42, h)} ${P(x + px, y + py + 0.42, h)}`}
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}
