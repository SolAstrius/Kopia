import { useEffect, useMemo, useRef } from "react";
import { Alert, AppState, Platform } from "react-native";
import { Accelerometer } from "expo-sensors";
import NetInfo from "@react-native-community/netinfo";
import { useSession } from "@/auth/use-session";
import { useSecanda } from "@/secanda/use-secanda";
import {
  configureDiagnosticAuth,
  diagnostics,
  flushDiagnosticReports,
  importAndroidNativeCrash,
  uploadShakeDiagnostics,
} from "./client-log";

export function DiagnosticShakeProvider({ children }: { children: React.ReactNode }) {
  const { sessionToken } = useSession();
  const { session: secandaSession } = useSecanda();
  const lastSpike = useRef(0);
  const lastPrompt = useRef(0);
  const spikes = useRef(0);
  const tokens = useMemo(
    () =>
      [sessionToken, secandaSession?.sessionToken].filter(
        (token): token is string => Boolean(token) && !token!.startsWith("kp1."),
      ),
    [secandaSession?.sessionToken, sessionToken],
  );
  const canSendDiagnostics = tokens.length > 0;

  useEffect(() => {
    configureDiagnosticAuth(tokens);
    if (!canSendDiagnostics) return;
    void importAndroidNativeCrash()
      .then(() => flushDiagnosticReports(tokens))
      .catch((error) =>
        diagnostics.record("warn", "diagnostics", "Android native crash recovery deferred", {
          cause: error instanceof Error ? error.message : String(error),
        }),
      );
    const network = NetInfo.addEventListener((state) => {
      if (state.isConnected) {
        void flushDiagnosticReports(tokens);
      }
    });
    const timer = setInterval(() => {
      void flushDiagnosticReports(tokens);
    }, 30_000);
    return () => {
      network();
      clearInterval(timer);
    };
  }, [canSendDiagnostics, tokens]);

  useEffect(() => {
    diagnostics.record("info", "lifecycle", "Diagnostic shake listener mounted", { platform: Platform.OS });
    const appState = AppState.addEventListener("change", (state) => {
      diagnostics.record("info", "lifecycle", `App state: ${state}`);
      if (state === "active") {
        void flushDiagnosticReports(tokens);
      }
    });
    Accelerometer.setUpdateInterval(100);
    let subscription: { remove: () => void } | null = null;
    void Accelerometer.isAvailableAsync()
      .then((available) => {
        if (!available) return;
        subscription = Accelerometer.addListener(({ x, y, z }) => {
          const now = Date.now();
          const force = Math.sqrt(x * x + y * y + z * z);
          if (Math.abs(force - 1) < 1.55) return;
          spikes.current = now - lastSpike.current < 700 ? spikes.current + 1 : 1;
          lastSpike.current = now;
          if (spikes.current < 2 || now - lastPrompt.current < 8_000) return;
          spikes.current = 0;
          lastPrompt.current = now;
          diagnostics.record("info", "diagnostics", "Shake gesture detected");
          Alert.alert(
            canSendDiagnostics ? "Send diagnostics?" : "Diagnostics",
            canSendDiagnostics
              ? "Send up to 200 redacted app events and device and app versions. Reports are deleted after 7 days."
              : "Connect CampusNet or SECANDA to send diagnostics.",
            canSendDiagnostics
              ? [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Send",
                    onPress: () =>
                      void uploadShakeDiagnostics(tokens)
                        .then((id) =>
                          Alert.alert(
                            "Diagnostics sent",
                            `Report ${id.slice(0, 8)} was uploaded and will expire after 7 days.`,
                          ),
                        )
                        .catch((error) =>
                          Alert.alert(
                            "Could not send diagnostics",
                            error instanceof Error ? error.message : "Try again later.",
                          ),
                        ),
                  },
                ]
              : [{ text: "OK" }],
          );
        });
      })
      .catch(() => undefined);
    return () => {
      subscription?.remove();
      appState.remove();
    };
  }, [canSendDiagnostics, tokens]);

  return children;
}
