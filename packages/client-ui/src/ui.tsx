"use client";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { ChevronRight, Layers } from "./icons";

/**
 * The web app sets --workspace-* to its own light and dark theme. Native apps,
 * and pages that do not set them, use the dark value.
 */
const themed = (name: string, dark: string) =>
  Platform.OS === "web" ? `var(--workspace-${name}, ${dark})` : dark;

export const color = {
  bg: themed("bg", "#0D1017"),
  panel: themed("panel", "#171C26"),
  stroke: themed("stroke", "#2A3140"),
  field: themed("field", "#414C61"),
  muted: themed("muted", "#A1ACBE"),
  ink: themed("ink", "#F4F7FB"),
  accent: themed("accent", "#95B8FF"),
  selected: themed("selected", "#203559"),
  blue: themed("button", "#2459C9"),
  onBlue: themed("on-button", "#F4F7FB"),
  danger: themed("danger", "#FFACAC"),
};
export const palette = [
  "426BD9",
  "9C69D3",
  "DE7960",
  "2D9984",
  "CF9B33",
  "6585A9",
];
export const games: Record<string, string> = {
  pokemon: "Pokémon",
  magic: "Magic",
  yugioh: "Yu-Gi-Oh!",
  onepiece: "One Piece",
  lorcana: "Lorcana",
  dragonball: "Dragon Ball",
};
export const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  body: {
    width: "100%",
    maxWidth: 880,
    alignSelf: "center",
    padding: 20,
    gap: 18,
    paddingBottom: 42,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  wrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
  },
  grow: { flex: 1, minWidth: 0 },
  stack: { gap: 10 },
  title: {
    color: color.ink,
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.7,
  },
  heading: {
    color: color.ink,
    fontSize: 18,
    fontWeight: "600",
    letterSpacing: -0.25,
  },
  text: { color: color.ink, fontSize: 15, lineHeight: 21, fontWeight: "500" },
  meta: { color: color.muted, fontSize: 13, lineHeight: 19 },
  label: {
    color: color.muted,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  panel: {
    backgroundColor: color.panel,
    borderWidth: 1,
    borderColor: color.stroke,
    borderRadius: 16,
    padding: 16,
    gap: 14,
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: color.stroke,
    paddingVertical: 14,
  },
  field: {
    backgroundColor: color.bg,
    borderColor: color.field,
    borderWidth: 1,
    borderRadius: 11,
    color: color.ink,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 48,
    fontSize: 16,
  },
  button: {
    borderRadius: 11,
    minHeight: 44,
    paddingHorizontal: 14,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: color.blue,
    flexDirection: "row",
    gap: 8,
  },
  quiet: {
    backgroundColor: color.panel,
    borderColor: color.stroke,
    borderWidth: 1,
  },
  chip: {
    borderWidth: 1,
    borderColor: color.stroke,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  active: { borderColor: color.accent, backgroundColor: color.selected },
  notice: { color: color.accent, fontSize: 14, lineHeight: 20 },
  cover: {
    height: 64,
    width: 46,
    borderRadius: 6,
    backgroundColor: color.stroke,
    alignItems: "center",
    justifyContent: "center",
  },
});

export function Button({
  title,
  onPress,
  disabled,
  quiet,
  icon,
  testID,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  quiet?: boolean;
  icon?: React.ReactNode;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!disabled }}
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        quiet && styles.quiet,
        { opacity: disabled ? 0.45 : pressed ? 0.72 : 1 },
      ]}
    >
      {icon}
      <Text
        style={[
          styles.text,
          { color: quiet ? color.ink : color.onBlue, fontWeight: "600" },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.meta}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={color.muted}
        style={styles.field}
        {...props}
      />
    </View>
  );
}
export function Chip({
  title,
  onPress,
  selected,
}: {
  title: string;
  onPress: () => void;
  selected: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={title}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.active]}
    >
      <Text style={[styles.text, selected && { color: color.accent }]}>
        {title}
      </Text>
    </Pressable>
  );
}
export function Row({
  title,
  detail,
  onPress,
  image,
  icon,
  suffix,
  testID,
}: {
  title: string;
  detail?: string;
  onPress?: () => void;
  image?: string;
  icon?: React.ReactNode;
  suffix?: string;
  testID?: string;
}) {
  const content = (
    <>
      {icon ??
        (image &&
        (image.startsWith("https://") ||
          image.startsWith("file://") ||
          image.startsWith("data:image/jpeg;base64,")) ? (
          <Image
            style={styles.cover}
            source={{ uri: image }}
            resizeMode="contain"
          />
        ) : null)}
      <View style={[styles.grow, { gap: 3 }]}>
        <Text style={styles.text}>{title}</Text>
        {!!detail && <Text style={styles.meta}>{detail}</Text>}
      </View>
      {!!suffix && <Text style={styles.notice}>{suffix}</Text>}
      {onPress && <ChevronRight size={17} color={color.muted} />}
    </>
  );
  return onPress ? (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [
        styles.divider,
        styles.row,
        pressed && { opacity: 0.65 },
      ]}
    >
      {content}
    </Pressable>
  ) : (
    <View style={[styles.divider, styles.row]}>{content}</View>
  );
}
export function Brand() {
  return (
    <View style={[styles.row, { gap: 8 }]}>
      <Layers color={color.accent} size={24} />
      <Text style={[styles.heading, { fontSize: 21, letterSpacing: -0.7 }]}>
        TCGer
      </Text>
    </View>
  );
}
export function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}
export function Loading({
  error,
  retry,
}: {
  error?: string;
  retry: () => void;
}) {
  return error ? (
    <View style={styles.stack}>
      <Text accessibilityRole="alert" style={{ color: color.danger }}>
        {error}
      </Text>
      <Button quiet title="Try again" onPress={retry} />
    </View>
  ) : (
    <ActivityIndicator color={color.accent} accessibilityLabel="Loading" />
  );
}

// A changed key hides existing data before effects run. An aborted request is
// ignored even if the underlying platform completes it after cancellation.
export function useLoad<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
) {
  const [state, set] = useState<{ key: string; value?: T; error?: string }>();
  const [attempt, retry] = useState(0);
  const id = key + "#" + attempt;
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) set({ key: id, value });
      },
      (error) => {
        if (!controller.signal.aborted) set({ key: id, error: message(error) });
      },
    );
    return () => controller.abort();
  }, [id]);
  return {
    ...(state?.key === id ? state : {}),
    retry: () => retry((n) => n + 1),
  };
}
