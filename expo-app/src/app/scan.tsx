import { useEffect, useRef, useState } from "react";
import { useRouter } from "expo-router";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import * as Haptics from "expo-haptics";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, AppState, Linking, Modal, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DrawnButton } from "@/components/drawn-button";
import { DetailScreen } from "@/components/detail-screen";
import { SketchFrame } from "@/components/drawably-native";
import { EmptyState, LoadingState } from "@/components/feedback";
import { PaymentSuccess } from "@/components/payment-success";
import { diagnostics } from "@/diagnostics/client-log";
import { useProfile } from "@/profile/profile-provider";
import { useSecanda } from "@/secanda/use-secanda";
import { ScanPaymentGate } from "@/secanda/scan-payment-gate";
import { fetchBalanceShares, payWithBalanceShare } from "@/secanda/client";
import type { BalanceShareGrant, PaymentReceipt } from "@/secanda/types";
import { colors, fonts, spacing } from "@/theme/tokens";

function receiptAmount(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`.trim();
  }
}

export default function ScanScreen() {
  const { profile, ready: profileReady } = useProfile();
  const { session: secandaSession, isPaying, pay } = useSecanda();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [payload, setPayload] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sharePicker, setSharePicker] = useState(false);
  const [incomingShares, setIncomingShares] = useState<BalanceShareGrant[]>([]);
  const [sharedPaying, setSharedPaying] = useState(false);
  const [startingPayment, setStartingPayment] = useState(false);
  const [selectedShare, setSelectedShare] = useState<BalanceShareGrant | null>(null);
  const paymentController = useRef<AbortController | null>(null);
  const paymentGate = useRef(new ScanPaymentGate());
  const paying = startingPayment || isPaying || sharedPaying;
  const instantPayment = profile.instantPayments !== false;

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        paymentController.current?.abort();
      }
    });
    return () => {
      subscription.remove();
      paymentController.current?.abort();
    };
  }, []);

  const scanned = ({ data }: BarcodeScanningResult) => {
    if (!profileReady || AppState.currentState !== "active" || !paymentGate.current.capture(data)) return;
    setPayload(data);
    diagnostics.record("info", "scan", "Terminal QR detected", { lens: "default" });
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    if (secandaSession && instantPayment) {
      if (selectedShare) startSharedPayment(selectedShare, data);
      else startPayment(data);
    }
  };

  const reset = () => {
    if (!paymentGate.current.reset()) return;
    setPayload(null);
    setReceipt(null);
    setError(null);
    setSharePicker(false);
  };

  const closeScanner = () => {
    router.canGoBack() ? router.back() : router.replace("/(tabs)/home");
  };

  const openSharePicker = async () => {
    if (!secandaSession) return;
    setError(null);
    setSharePicker(true);
    try {
      const grants = await fetchBalanceShares(secandaSession, "incoming");
      setIncomingShares(grants.filter((grant) => grant.status === "active"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Shared balances could not be loaded.");
    }
  };

  const startSharedPayment = (grant: BalanceShareGrant, qr = payload) => {
    if (!secandaSession || !qr || paying) return;
    const controller = paymentGate.current.begin();
    if (!controller) return;
    paymentController.current = controller;
    setSharedPaying(true);
    setError(null);
    setSharePicker(false);
    void payWithBalanceShare(secandaSession, grant.id, qr, controller.signal)
      .then((result) => {
        setReceipt(result.receipt);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      })
      .catch((cause) => {
        setError(cause instanceof Error ? cause.message : "Shared payment failed.");
      })
      .finally(() => {
        paymentGate.current.finish(controller);
        if (paymentController.current === controller) paymentController.current = null;
        setSharedPaying(false);
      });
  };

  const selectSharedBalance = (grant: BalanceShareGrant) => {
    setSelectedShare(grant);
    setSharePicker(false);
  };

  const startPayment = (qr = payload) => {
    if (!qr || paying || !secandaSession) return;
    const controller = paymentGate.current.begin();
    if (!controller) return;
    paymentController.current = controller;
    setStartingPayment(true);
    setError(null);
    void pay(qr, controller.signal, (settled) =>
      setReceipt((current) => (current?.paymentId === settled.paymentId ? settled : current)),
    )
      .then((result) => {
        setReceipt(result);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      })
      .catch((cause) => {
        setError(cause instanceof Error ? cause.message : "SECANDA payment failed.");
      })
      .finally(() => {
        paymentGate.current.finish(controller);
        if (paymentController.current === controller) paymentController.current = null;
        setStartingPayment(false);
      });
  };

  const authorize = () => {
    if (selectedShare) startSharedPayment(selectedShare);
    else startPayment();
  };

  if (!permission?.granted) {
    const canAskForCamera = permission?.canAskAgain;
    return (
      <DetailScreen title="scan & pay" onBack={closeScanner}>
        {permission ? (
          <>
            <EmptyState
              title="Allow camera access"
              detail={
                canAskForCamera
                  ? "The camera scans payment QR codes."
                  : "Allow camera access in Settings to scan QR codes."
              }
            />
            <DrawnButton
              label={canAskForCamera ? "Allow camera" : "Open settings"}
              onPress={() => void (canAskForCamera ? requestPermission() : Linking.openSettings())}
            />
          </>
        ) : (
          <LoadingState label="Checking camera access…" />
        )}
      </DetailScreen>
    );
  }

  return (
    <View style={styles.scannerRoot}>
      <StatusBar style="light" />
      <CameraView
        active
        autofocus="on"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        facing="back"
        mode="picture"
        mute
        onBarcodeScanned={payload || sharePicker || !profileReady ? undefined : scanned}
        onMountError={({ message }) => {
          diagnostics.record("error", "scan", "Camera session failed", { message });
        }}
        style={styles.camera}
      />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close scanner"
        onPress={closeScanner}
        style={[styles.closeButton, { top: insets.top + 8 }]}
      >
        <Text style={styles.closeIcon}>×</Text>
      </Pressable>

      {!payload && !receipt ? (
        <View style={[styles.idleHint, { bottom: Math.max(insets.bottom, 18) }]}>
          <Text style={styles.idleHintText}>
            {!profileReady
              ? "Opening wallet…"
              : instantPayment
                ? "Scan the terminal QR to pay instantly"
                : "Scan the terminal QR code"}
          </Text>
          {secandaSession ? (
            <Pressable accessibilityRole="button" onPress={() => void openSharePicker()} style={styles.sourceButton}>
              <Text style={[styles.idleHintText, { color: colors.marker }]}>
                {selectedShare ? `Using ${selectedShare.ownerName}’s balance · change` : "Your campus card · change"}
              </Text>
            </Pressable>
          ) : null}
          {error ? <Text style={styles.panelError}>{error}</Text> : null}
        </View>
      ) : (
        <View style={[styles.bottomPanel, { paddingBottom: Math.max(insets.bottom, 18) }]}>
          {receipt ? (
            <>
              <PaymentSuccess />
              <Text accessibilityLiveRegion="polite" style={styles.panelTitle}>
                {receipt.outcome === "paid" ? "Payment confirmed" : "Operation complete"}
              </Text>
              {receipt?.amount === undefined ? null : (
                <Text style={styles.amount}>{receiptAmount(receipt.amount, receipt.currency)}</Text>
              )}
              <Text style={styles.panelDetail}>
                {receipt.detailAvailable || receipt.amount !== undefined
                  ? `${receipt.merchant} · Reference ${receipt.reference}`
                  : `Operation ID ${receipt.paymentId}`}
              </Text>
              <DrawnButton label="Done" onPress={closeScanner} style={{ marginTop: 16 }} />
              <DrawnButton label="Scan another" variant="quiet" onPress={reset} style={styles.actionButton} />
            </>
          ) : payload ? (
            <>
              <Text accessibilityLiveRegion="polite" style={styles.panelTitle}>
                {paying ? "Paying…" : error ? "Payment not completed" : "Ready to pay"}
              </Text>
              {!paying && !error && secandaSession ? (
                <Text style={styles.panelDetail}>
                  {selectedShare ? `${selectedShare.ownerName}’s balance` : "Campus card"}
                </Text>
              ) : null}
              {error ? <Text style={styles.panelError}>{error}</Text> : null}
              {!secandaSession ? (
                <DrawnButton
                  label="Link wallet"
                  onPress={() => router.push("/(tabs)/wallet")}
                  style={{ marginTop: 12 }}
                />
              ) : paying ? (
                <>
                  <View style={styles.inlineStatus}>
                    <ActivityIndicator color={colors.blue} />
                    <Text style={[styles.panelDetail, { flexShrink: 1 }]}>
                      Keep the app open until the terminal confirms.
                    </Text>
                  </View>
                  <DrawnButton
                    label="Cancel payment"
                    variant="outline"
                    onPress={() => paymentController.current?.abort()}
                  />
                </>
              ) : (
                <>
                  <DrawnButton label={error ? "Try again" : "Pay now"} onPress={authorize} style={{ marginTop: 12 }} />
                  <DrawnButton
                    label="Use shared balance"
                    variant="outline"
                    onPress={() => void openSharePicker()}
                    style={styles.actionButton}
                  />
                  <DrawnButton label="Scan another" variant="quiet" onPress={reset} style={styles.actionButton} />
                </>
              )}
            </>
          ) : null}
        </View>
      )}
      <Modal animationType="slide" onRequestClose={() => setSharePicker(false)} transparent visible={sharePicker}>
        <View style={styles.scrim}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text selectable style={styles.sheetTitle}>
                Payment source
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setSharePicker(false)}
                style={styles.sheetCloseButton}
              >
                <Text style={styles.close}>Close</Text>
              </Pressable>
            </View>
            <View style={{ marginTop: 16 }}>
              <DrawnButton
                label="Use campus card"
                variant="outline"
                onPress={() => {
                  setSelectedShare(null);
                  setSharePicker(false);
                }}
                style={{ marginBottom: 16 }}
              />
              {incomingShares.length === 0 ? (
                <Text selectable style={styles.emptyFriends}>
                  No shared balances.
                </Text>
              ) : (
                incomingShares.map((grant, index) => (
                  <Pressable key={grant.id} onPress={() => selectSharedBalance(grant)} style={styles.friendRow}>
                    <SketchFrame
                      fill={colors.marker}
                      radius={14}
                      seed={971 + index * 37}
                      stroke={colors.line}
                      strokeWidth={1.2}
                      treatment="outline"
                    />
                    <View style={styles.friendAvatar}>
                      <SketchFrame
                        shape="circle"
                        fill={colors.marker}
                        seed={983 + index * 41}
                        stroke={colors.blue}
                        strokeWidth={1.2}
                      />
                      <Text selectable style={styles.friendInitials}>
                        {grant.ownerName
                          .split(/\s+/u)
                          .slice(0, 2)
                          .map((part) => part[0])
                          .join("")
                          .toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text selectable style={styles.friendName}>
                        {grant.ownerName}
                      </Text>
                      <Text selectable style={styles.friendDetail}>
                        {grant.mode === "once" ? "1 transaction" : `1 ${grant.mode}`} · expires{" "}
                        {new Intl.DateTimeFormat("en", {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        }).format(new Date(grant.expiresAt))}
                      </Text>
                    </View>
                    <View style={{ width: 18, height: 18 }}>
                      <SketchFrame shape="arrow" seed={997 + index * 43} stroke={colors.blue} strokeWidth={1.6} />
                    </View>
                  </Pressable>
                ))
              )}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = {
  scannerRoot: { flex: 1, backgroundColor: colors.camera },
  camera: { position: "absolute" as const, inset: 0 },
  closeButton: {
    position: "absolute" as const,
    left: spacing.screenGutter,
    width: spacing.touchTarget,
    height: spacing.touchTarget,
    borderRadius: spacing.touchTarget / 2,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    backgroundColor: "rgba(5,13,27,0.65)",
  },
  closeIcon: { color: "#FFFFFF", fontFamily: fonts.regular, fontSize: 31, lineHeight: 33, marginTop: -2 },
  idleHint: {
    position: "absolute" as const,
    alignSelf: "center" as const,
    maxWidth: "84%" as const,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
    backgroundColor: "rgba(5,13,27,0.78)",
  },
  sourceButton: { minHeight: spacing.touchTarget, justifyContent: "center" as const },
  idleHintText: { color: "#FFFFFF", fontFamily: fonts.medium, fontSize: 13, textAlign: "center" as const },
  bottomPanel: {
    position: "absolute" as const,
    left: 12,
    right: 12,
    bottom: 10,
    borderRadius: 24,
    borderCurve: "continuous" as const,
    paddingHorizontal: 20,
    paddingTop: 19,
    backgroundColor: "rgba(255,255,255,0.96)",
    shadowColor: "#000000",
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  actionButton: { marginTop: 10 },
  panelTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 23, letterSpacing: -0.7, lineHeight: 27 },
  panelDetail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 18, marginTop: 5 },
  panelError: { color: colors.error, fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 18, marginTop: 8 },
  amount: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 21, marginTop: 2 },
  inlineStatus: { flexDirection: "row" as const, alignItems: "center" as const, gap: 9, marginVertical: 12 },
  scrim: { flex: 1, backgroundColor: "rgba(16,30,56,0.28)", justifyContent: "flex-end" as const },
  sheet: {
    backgroundColor: colors.paper,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 24,
    paddingTop: 22,
    paddingBottom: 36,
  },
  sheetHeader: {
    flexDirection: "row" as const,
    justifyContent: "space-between" as const,
    alignItems: "center" as const,
  },
  sheetTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 19, letterSpacing: -0.4 },
  close: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13 },
  sheetCloseButton: {
    minWidth: spacing.touchTarget,
    minHeight: spacing.touchTarget,
    alignItems: "flex-end" as const,
    justifyContent: "center" as const,
  },
  emptyFriends: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19, paddingVertical: 18 },
  friendRow: {
    flexDirection: "row" as const,
    gap: 13,
    alignItems: "center" as const,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
    position: "relative" as const,
  },
  friendAvatar: {
    width: 38,
    height: 38,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    position: "relative" as const,
  },
  friendInitials: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  friendName: { color: colors.ink, fontFamily: fonts.medium, fontSize: 14.5 },
  friendDetail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11.5, marginTop: 2 },
};
