import { Platform } from "react-native";

function font(name: string) {
  return Platform.OS === "web" ? `${name}, ui-sans-serif, system-ui, sans-serif` : name;
}

export const colors = {
  // Variant E uses a quiet blue-white canvas with true-white content cards.
  // Keeping these values central makes the product feel coherent on every
  // route, not just on the newly added Home screen.
  paper: "#F4F6FB",
  surface: "#FFFFFF",
  ink: "#111C33",
  blue: "#2F6BFF",
  bluePressed: "#1B4FD8",
  marker: "#BBD5FF",
  blueWash: "#E5EEFF",
  blueLine: "#89ABF0",
  muted: "#5B6B82",
  line: "#C7D3E6",
  lineStrong: "#C7D3E6",
  faint: "#8D9CB2",
  metaOnMarker: "#4A5A75",
  divider: "#EDF1F9",
  error: "#B42318",
  success: "#087A55",
  camera: "#07101F",
} as const;

export const accents = {
  blue: { background: colors.blueWash, marker: colors.marker, ink: colors.bluePressed },
  violet: { background: "#F0EAFF", marker: "#D9C8FF", ink: "#6342AD" },
  green: { background: "#E3F5EE", marker: "#B7E5D5", ink: "#08664F" },
  amber: { background: "#FFF0D8", marker: "#F9DBA7", ink: "#854B0D" },
} as const;

export const fonts = {
  regular: font("WorkSans_400Regular"),
  medium: font("WorkSans_500Medium"),
  semibold: font("WorkSans_600SemiBold"),
  serif: font("Spectral_400Regular_Italic"),
} as const;

export const spacing = {
  page: 26,
  screenGutter: 16,
  screenTop: 16,
  sectionGap: 12,
  touchTarget: 48,
  xs: 6,
  sm: 10,
  md: 14,
  lg: 22,
  xl: 30,
} as const;

export const radii = {
  button: 14,
  card: 20,
  small: 12,
  pill: 999,
} as const;
