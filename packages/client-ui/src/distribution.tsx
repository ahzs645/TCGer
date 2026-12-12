"use client";
import { View } from "react-native";

// Use the same proportional segments in the full dashboard and compact view.
export function DistributionBar({
  segments,
  background,
  label,
}: {
  segments: readonly { key: string; weight: number; color: string }[];
  background: string;
  label: string;
}) {
  const positive = segments.filter((part) => part.weight > 0);
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={{
        height: 9,
        backgroundColor: background,
        flexDirection: "row",
        borderRadius: 8,
        overflow: "hidden",
        gap: positive.length > 1 ? 2 : 0,
      }}
    >
      {positive.map((part) => (
        <View
          key={part.key}
          style={{ flex: part.weight, backgroundColor: part.color }}
        />
      ))}
    </View>
  );
}
