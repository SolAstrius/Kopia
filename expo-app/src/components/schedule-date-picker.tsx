import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { colors, fonts } from "@/theme/tokens";
import { addDays, sameDay, startOfWeek } from "@/utils/dates";

export function ScheduleDatePicker({ value, onChange }: { value: Date; onChange: (date: Date) => void }) {
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const first = startOfWeek(month);
  const label = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(month);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
          style={{ minWidth: 44, minHeight: 44, justifyContent: "center" }}
        >
          <Text style={{ color: colors.blue, fontSize: 28 }}>‹</Text>
        </Pressable>
        <Text selectable style={{ fontFamily: fonts.semibold, color: colors.ink }}>
          {label}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next month"
          onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
          style={{ minWidth: 44, minHeight: 44, alignItems: "flex-end", justifyContent: "center" }}
        >
          <Text style={{ color: colors.blue, fontSize: 28 }}>›</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: "row" }}>
        {["M", "T", "W", "T", "F", "S", "S"].map((day, i) => (
          <Text key={i} style={{ flex: 1, textAlign: "center", color: colors.muted, fontFamily: fonts.medium }}>
            {day}
          </Text>
        ))}
      </View>
      {Array.from({ length: 6 }, (_, week) => (
        <View key={week} style={{ flexDirection: "row" }}>
          {Array.from({ length: 7 }, (_, day) => {
            const date = addDays(first, week * 7 + day);
            const selected = sameDay(date, value);
            return (
              <Pressable
                key={day}
                accessibilityRole="button"
                accessibilityLabel={date.toDateString()}
                accessibilityState={{ selected }}
                onPress={() => onChange(date)}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: selected ? colors.blue : "transparent",
                }}
              >
                <Text
                  style={{
                    color: selected ? colors.paper : date.getMonth() === month.getMonth() ? colors.ink : colors.muted,
                    fontFamily: fonts.medium,
                  }}
                >
                  {date.getDate()}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
