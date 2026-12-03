// Small calm UI kit for the app, following packages/ui tokens. All touch targets are at least 44 px.
import * as React from "react";
import {
  ActivityIndicator,
  Pressable,
  type PressableProps,
  ScrollView,
  StyleSheet,
  Text as RNText,
  TextInput,
  type TextInputProps,
  type TextProps,
  View,
  type ViewProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, fontFor, radius, spacing, touchTarget } from "../theme";

export function Text({
  style,
  children,
  weight = "regular",
  muted,
  size = 16,
  ...rest
}: TextProps & { weight?: "regular" | "semibold"; muted?: boolean; size?: number }) {
  const str = React.Children.toArray(children)
    .filter((c) => typeof c === "string")
    .join("");
  return (
    <RNText
      {...rest}
      style={[
        {
          fontFamily: fontFor(str, weight),
          fontSize: size,
          lineHeight: Math.round(size * 1.5),
          color: muted ? colors.inkMuted : colors.ink,
        },
        style,
      ]}
    >
      {children}
    </RNText>
  );
}

export function Title({ children }: { children: React.ReactNode }) {
  return (
    <Text
      weight="semibold"
      size={24}
      style={{ color: colors.navy, marginBottom: spacing.sm }}
      accessibilityRole="header"
    >
      {children}
    </Text>
  );
}

export function Screen({
  children,
  scroll = true,
  padded = true,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  padded?: boolean;
}) {
  const inner = (
    <View style={{ padding: padded ? spacing.md : 0, paddingBottom: 96, gap: spacing.md }}>{children}</View>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.page }} edges={["top", "left", "right"]}>
      {scroll ? (
        <ScrollView keyboardShouldPersistTaps="handled">{inner}</ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{inner}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({ style, ...rest }: ViewProps) {
  return <View {...rest} style={[styles.card, style]} />;
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
export function Button({
  title,
  variant = "primary",
  loading,
  disabled,
  style,
  ...rest
}: PressableProps & { title: string; variant?: Variant; loading?: boolean }) {
  const bg = { primary: colors.teal, secondary: colors.surface, ghost: "transparent", danger: colors.danger }[
    variant
  ];
  const fg = variant === "primary" || variant === "danger" ? "#fff" : colors.navy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
      disabled={disabled || loading}
      {...rest}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: bg,
          borderColor: variant === "secondary" ? colors.line : bg,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
        typeof style === "function" ? undefined : style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text weight="semibold" style={{ color: fg }}>
          {title}
        </Text>
      )}
    </Pressable>
  );
}

export function Input({ label, error, style, ...rest }: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text weight="semibold" size={14}>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.inkMuted}
        {...rest}
        style={[
          styles.input,
          { borderColor: error ? colors.danger : colors.line, fontFamily: fontFor(String(rest.value ?? "")) },
          style,
        ]}
      />
      {error ? (
        <Text size={14} style={{ color: colors.danger }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "teal" | "success" | "warning" | "danger";
}) {
  const map = {
    neutral: [colors.page, colors.inkMuted],
    teal: [colors.tealSoft, colors.tealDark],
    success: ["#E7F4EC", colors.success],
    warning: ["#FBF1E2", colors.warning],
    danger: [colors.dangerSoft, colors.danger],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View
      style={{
        backgroundColor: bg,
        borderRadius: radius.pill,
        paddingHorizontal: 10,
        paddingVertical: 2,
        alignSelf: "flex-start",
      }}
    >
      <Text size={13} weight="semibold" style={{ color: fg }}>
        {children}
      </Text>
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && { backgroundColor: colors.teal, borderColor: colors.teal }]}
    >
      <Text size={14} weight="semibold" style={{ color: selected ? "#fff" : colors.ink }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <View style={{ padding: spacing.xl, alignItems: "center", gap: spacing.sm }} accessibilityLabel={label}>
      <ActivityIndicator color={colors.teal} />
    </View>
  );
}

export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <Card style={{ alignItems: "center", paddingVertical: spacing.xl }}>
      <Text weight="semibold">{title}</Text>
      {body ? (
        <Text muted style={{ textAlign: "center" }}>
          {body}
        </Text>
      ) : null}
    </Card>
  );
}

export function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        gap: spacing.md,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: colors.line,
      }}
    >
      <Text muted>{label}</Text>
      <View style={{ flexShrink: 1, alignItems: "flex-end" }}>
        {typeof value === "string" ? <Text weight="semibold">{value}</Text> : value}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    gap: spacing.sm,
  },
  button: {
    minHeight: touchTarget,
    borderRadius: radius.control,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    minHeight: touchTarget,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 12,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  chip: {
    minHeight: touchTarget,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    justifyContent: "center",
  },
});
