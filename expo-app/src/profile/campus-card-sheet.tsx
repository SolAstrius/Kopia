import { useEffect, useRef, useState } from "react";
import { AppState, Modal, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useProfile } from "./profile-provider";
import { OriginalCampusCard } from "./original-campus-card";
import { LibraryIdCard } from "./library-id-card";
import { PersonalSettings } from "./personal-settings";
import { useCardLayout } from "./use-card-layout";
import { useSecanda } from "@/secanda/use-secanda";
import { validateCampusCard } from "@/secanda/client";
import type { CardValidation } from "@/secanda/types";
import { DrawnButton } from "@/components/drawn-button";
import { SketchChip } from "@/components/sketch-components";
import { colors, fonts } from "@/theme/tokens";
export function CampusCardSheet({
  visible,
  onClose,
  initialMode = "official",
}: {
  visible: boolean;
  onClose: () => void;
  initialMode?: "official" | "personal";
}) {
  const { ready } = useProfile();
  const { wallet, session, cardRevision } = useSecanda();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<"official" | "personal">(initialMode);
  const [idView, setIdView] = useState<"campus" | "library">("campus");
  useEffect(() => {
    if (visible) {
      setMode(initialMode);
      setIdView("campus");
    }
  }, [initialMode, visible]);
  const [selected, setSelected] = useState<string | null>(null);
  const card = wallet?.cards?.find((item) => item.id === selected) ?? wallet?.cards?.[0];
  const layout = useCardLayout(session, card?.id, visible && mode === "official", cardRevision);
  const [validation, setValidation] = useState<CardValidation | null>(null),
    [validating, setValidating] = useState(false),
    [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setValidation(null);
    setError(null);
    setValidating(false);
    return () => {
      pending.current?.abort();
      pending.current = null;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [visible, card?.id, session?.user.id]);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        setValidation(null);
        pending.current?.abort();
      }
    });
    return () => listener.remove();
  }, []);
  const validate = async () => {
    if (!session || !card || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setValidating(true);
    setError(null);
    setValidation(null);
    if (timer.current) clearTimeout(timer.current);
    try {
      const value = await validateCampusCard(session, card.id, controller.signal);
      if (controller.signal.aborted) return;
      setValidation(value);
      timer.current = setTimeout(() => setValidation(null), 4000);
    } catch {
      if (!controller.signal.aborted)
        setError("SECANDA could not validate the card. Connect to the internet and try again.");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setValidating(false);
      }
    }
  };
  const imageDate = layout.layout.front?.updatedAt ?? layout.layout.back?.updatedAt;
  const canShow = ready && (layout.layout.front || layout.layout.back);
  const validLabel = validation
    ? validation.valid
      ? "Valid"
      : validation.status === "needsActivation"
        ? "Renewal required"
        : "Not valid"
    : "Validate";
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.paper, paddingTop: Platform.OS === "android" ? insets.top : 0 }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            paddingHorizontal: 22,
            paddingTop: Platform.OS === "android" ? 14 : 24,
            paddingBottom: Math.max(insets.bottom, 24),
            gap: 20,
          }}
          style={{ backgroundColor: colors.paper }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 24, color: colors.ink }}>
              {mode === "personal" ? "Settings" : idView === "library" ? "Library ID" : "Digital ID"}
            </Text>
            <Pressable accessibilityRole="button" onPress={onClose} style={{ minHeight: 44, justifyContent: "center" }}>
              <Text style={{ fontFamily: fonts.medium, color: colors.blue }}>Done</Text>
            </Pressable>
          </View>
          {/* DrawnButton's "hatched" variant (solid blue scribble fill + white text) reads fine on
       full-width buttons but turns illegible on a small pill like this one: the hand-drawn
       hatching is dense relative to the button size and swallows the white text. SketchChip's
       light-fill-plus-dark-text active style (used for the filter chips elsewhere) stays
       readable at this size, so it's used here instead. */}
          <View style={{ flexDirection: "row", gap: 8 }}>
            <SketchChip
              label="Campus Card"
              active={mode === "official"}
              onPress={() => {
                setMode("official");
                setIdView("campus");
              }}
            />
            <SketchChip label="Settings" active={mode === "personal"} onPress={() => setMode("personal")} />
          </View>
          {mode === "personal" ? (
            <PersonalSettings onClose={onClose} />
          ) : idView === "library" && card?.libraryId ? (
            <>
              <LibraryIdCard id={card.libraryId} logo={layout.layout.logo} />
              <DrawnButton label="Back to campus card" variant="outline" onPress={() => setIdView("campus")} />
            </>
          ) : (
            <>
              {canShow ? (
                <OriginalCampusCard key={card?.id} layout={layout.layout} validation={validation?.valid} />
              ) : (
                <View
                  style={{
                    minHeight: 210,
                    borderRadius: 18,
                    backgroundColor: "#F3F6FC",
                    padding: 24,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontFamily: fonts.regular, color: colors.ink, textAlign: "center" }}>
                    {!ready
                      ? "Loading your preference…"
                      : layout.busy
                        ? "Loading your SECANDA card…"
                        : !session
                          ? "Connect SECANDA to load your ID."
                          : "Card image is not available yet."}
                  </Text>
                </View>
              )}
              {/* Same illegibility issue as the Campus Card/Settings toggle above: DrawnButton's
        "hatched" selected style doesn't hold up on a small auto-width pill, so this uses
        SketchChip instead. */}
              {wallet?.cards && wallet.cards.length > 1 ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {wallet.cards.map((item) => (
                    <SketchChip
                      key={item.id}
                      label={item.number}
                      active={item.id === card?.id}
                      onPress={() => setSelected(item.id)}
                    />
                  ))}
                </View>
              ) : null}
              {card ? (
                <>
                  {card.libraryId ? (
                    <DrawnButton label="Show library ID" variant="outline" onPress={() => setIdView("library")} />
                  ) : null}
                  <View style={{ gap: 10 }}>
                    {[
                      ["Matriculation number", card.matriculationNumber],
                      ["Card number", card.number],
                      ["Status", card.status],
                    ]
                      .filter(([, value]) => value)
                      .map(([label, value]) => (
                        <View key={label} style={{ flexDirection: "row", justifyContent: "space-between", gap: 16 }}>
                          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted }}>{label}</Text>
                          <Text selectable style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.ink }}>
                            {value}
                          </Text>
                        </View>
                      ))}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    disabled={validating || !session}
                    onPress={() => void validate()}
                    style={{
                      minHeight: 52,
                      borderRadius: 26,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: validation ? (validation.valid ? "#DDF3E6" : "#FBE1E1") : colors.marker,
                      borderWidth: 1.5,
                      borderColor: validation ? (validation.valid ? colors.success : colors.error) : colors.blue,
                      opacity: validating ? 0.7 : 1,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: fonts.semibold,
                        fontSize: 16,
                        color: validation ? (validation.valid ? colors.success : colors.error) : colors.ink,
                      }}
                    >
                      {validating ? "Validating…" : validLabel}
                    </Text>
                  </Pressable>
                  {validation && !validation.valid ? (
                    <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.error }}>
                      {validation.status === "expired"
                        ? "This card has expired. Renew it in the official SECANDA app."
                        : validation.status === "notYetValid"
                          ? "This card is not valid yet."
                          : validation.status === "needsActivation"
                            ? "Activate this card in the official SECANDA app."
                            : "SECANDA reports that this card is inactive."}
                    </Text>
                  ) : null}
                </>
              ) : null}
              <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
                <Text style={{ flex: 1, fontFamily: fonts.regular, fontSize: 11, color: colors.muted }}>
                  {imageDate
                    ? `Saved ${new Date(imageDate).toLocaleString("en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
                    : "SECANDA"}
                  {layout.busy ? " · Updating…" : ""}
                </Text>
                {session ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={layout.busy}
                    onPress={layout.refresh}
                    style={{ paddingVertical: 10 }}
                  >
                    <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.blue }}>
                      {layout.busy ? "Updating…" : "Reload ID"}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              {layout.error ? (
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted }}>
                  Card refresh unavailable. {imageDate ? "Showing your saved card." : "Try again later."}
                </Text>
              ) : null}
              {error ? (
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.error }}>{error}</Text>
              ) : null}
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}
