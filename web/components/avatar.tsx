/**
 * Deterministic identicon for a wallet address: a mirrored 5×5 pattern drawn
 * in the accent colour, so every address gets a stable, recognisable mark.
 */
function cells(address: string) {
  const hex = address.toLowerCase().replace(/^0x/, "").padEnd(40, "0");
  const on: boolean[] = [];
  for (let row = 0; row < 5; row++)
    for (let col = 0; col < 3; col++) {
      const n = parseInt(hex[(row * 3 + col) % hex.length], 16);
      on.push(n % 2 === 0);
    }
  return on;
}

export function Avatar({
  address,
  size = 32,
}: {
  address: string;
  size?: number;
}) {
  const on = cells(address);
  const rects: { x: number; y: number }[] = [];
  for (let row = 0; row < 5; row++)
    for (let col = 0; col < 3; col++)
      if (on[row * 3 + col]) {
        rects.push({ x: col, y: row });
        if (col < 2) rects.push({ x: 4 - col, y: row });
      }
  return (
    <span className="avatar" style={{ width: size, height: size }}>
      <svg viewBox="-1 -1 7 7" aria-hidden="true">
        {rects.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={1} height={1} />
        ))}
      </svg>
    </span>
  );
}
