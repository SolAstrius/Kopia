import { Text, View } from "react-native";
import { colors, fonts } from "@/theme/tokens";
import { outcomeTone } from "@/results/result-model";

/** Long statuses and grades wrap instead of being squeezed into a fixed badge. */
export function ResultCard({
  title,
  code,
  detail,
  date,
  grade,
  score,
  status,
  credits,
  extra,
}: {
  title: string;
  code?: string;
  detail?: string;
  date?: string;
  grade?: string;
  score?: string;
  status?: string;
  credits?: number;
  extra?: string;
}) {
  const outcome = grade || status;
  const tone = outcomeTone(outcome);
  const tint = tone === "negative" ? "#AB3F35" : colors.blue;
  const shortOutcome = outcome && outcome.length <= 7;
  const metadata = [code, date, credits != null ? `${credits} ECTS` : undefined].filter(Boolean).join(" · ");
  return (
    <View style={{ paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.line, gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 13 }}>
        <Text selectable style={{ ...resultStyles.title, flex: 1 }}>
          {title}
        </Text>
        {shortOutcome ? (
          <Text
            selectable
            style={{
              color: tint,
              fontFamily: fonts.semibold,
              fontSize: 14,
              lineHeight: 19,
              fontVariant: ["tabular-nums"],
            }}
          >
            {outcome}
          </Text>
        ) : null}
      </View>
      {metadata ? (
        <Text selectable style={resultStyles.meta}>
          {metadata}
        </Text>
      ) : null}
      {detail ? (
        <Text selectable style={resultStyles.meta}>
          {detail}
        </Text>
      ) : null}
      {!shortOutcome ? (
        <Text selectable style={{ ...resultStyles.meta, color: tint }}>
          {outcome || "Not graded yet"}
        </Text>
      ) : null}
      {score && score !== outcome ? (
        <Text selectable style={resultStyles.meta}>
          Result {score}
        </Text>
      ) : null}
      {status && status.toLowerCase() !== outcome?.toLowerCase() ? (
        <Text selectable style={resultStyles.meta}>
          {status}
        </Text>
      ) : null}
      {extra ? (
        <Text selectable style={resultStyles.meta}>
          {extra}
        </Text>
      ) : null}
    </View>
  );
}

export const resultStyles = {
  title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5, lineHeight: 19 },
  meta: { color: colors.metaOnMarker, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 15 },
  heading: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
};
