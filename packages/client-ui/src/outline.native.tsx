import Svg, { Polygon, Circle } from "react-native-svg";
import type { Pocket } from "@tcg/client-runtime/scanner";
export function Outline({
  pockets,
  active,
  select,
  corner,
}: {
  pockets: Pocket[];
  active: number;
  select: (index: number) => void;
  corner: number;
}) {
  const q = pockets[active].quad;
  return (
    <Svg
      style={{ position: "absolute", top: 0, left: 0 }}
      width="100%"
      height="100%"
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
    >
      {pockets.map(({ index, quad }, i) => (
        <Polygon
          key={index}
          points={quad.map((p) => p.x * 1000 + "," + p.y * 1000).join(" ")}
          fill="transparent"
          stroke={i === active ? "#ffcc54" : "#67daca"}
          strokeWidth={5}
          onPress={() => select(i)}
        />
      ))}
      <Circle
        cx={q[+corner].x * 1000}
        cy={q[+corner].y * 1000}
        r="12"
        fill="#ffcc54"
      />
    </Svg>
  );
}
