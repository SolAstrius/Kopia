import { isCampusNetUnavailable } from "@/api/campusnet-availability";
import { AcademicWarmup } from "@/cache/academic-warmup";
import { ProfileProvider } from "@/profile/profile-provider";
import { NotificationProvider } from "@/notifications/notification-provider";
import NetInfo from "@react-native-community/netinfo";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { useFonts, WorkSans_400Regular, WorkSans_500Medium, WorkSans_600SemiBold } from "@expo-google-fonts/work-sans";
import { Spectral_400Regular_Italic } from "@expo-google-fonts/spectral";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SessionProvider } from "@/auth/session-provider";
import { SecandaProvider } from "@/secanda/session-provider";
import { useSecanda } from "@/secanda/use-secanda";
import { useSession } from "@/auth/use-session";
import { AcademicCacheProvider } from "@/cache/academic-cache-provider";
import { ScheduleProvider } from "@/schedule/schedule-provider";
import { colors } from "@/theme/tokens";
import { DiagnosticShakeProvider } from "@/diagnostics/shake-provider";
import { installDiagnosticLogging } from "@/diagnostics/client-log";
import { DiagnosticErrorBoundary } from "@/diagnostics/error-boundary";
import { WidgetSyncProvider } from "@/widgets/sync-provider";
import { Platform } from "react-native";

if (Platform.OS === "android") require("@/widgets/android/task-handler");

installDiagnosticLogging();

onlineManager.setEventListener((setOnline) =>
  NetInfo.addEventListener((state) => setOnline(Boolean(state.isConnected))),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: (failureCount, error) =>
        isCampusNetUnavailable(error) ||
        (typeof error === "object" && error !== null && "status" in error && error.status === 401)
          ? false
          : failureCount < 2,
    },
  },
});

void SplashScreen.preventAutoHideAsync();

function AppStack() {
  const { isAuthenticated, isGuest } = useSession();
  const { session: secandaSession } = useSecanda();
  const walletLinked = Boolean(secandaSession);
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }}>
      <Stack.Screen name="index" />
      <Stack.Protected guard={!isAuthenticated}>
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Protected guard={(isAuthenticated || isGuest) && !walletLinked}>
        <Stack.Screen name="link-wallet" />
      </Stack.Protected>
      <Stack.Protected guard={isAuthenticated || isGuest}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="scan" options={{ headerShown: false, gestureEnabled: true }} />
        <Stack.Screen name="campus-resource" options={{ gestureEnabled: true }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    WorkSans_400Regular,
    WorkSans_500Medium,
    WorkSans_600SemiBold,
    Spectral_400Regular_Italic,
    RobotoOriginal: require("../../assets/fonts/Roboto-Regular.ttf"),
    RobotoMonoOriginal: require("../../assets/fonts/RobotoMono-Regular.ttf"),
  });

  useEffect(() => {
    if (fontsLoaded || fontError) void SplashScreen.hideAsync();
  }, [fontError, fontsLoaded]);

  // Native text can retain its fallback font if mounted before registration.
  // Keep the splash up until every screen can use the actual design fonts.
  if (!fontsLoaded && !fontError) return null;

  return (
    <DiagnosticErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.paper }}>
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <AcademicCacheProvider>
              <AcademicWarmup />
              <ScheduleProvider>
                <SecandaProvider>
                  <DiagnosticShakeProvider>
                    <ProfileProvider>
                      <NotificationProvider>
                        <WidgetSyncProvider />
                        <StatusBar style="dark" />
                        <AppStack />
                      </NotificationProvider>
                    </ProfileProvider>
                  </DiagnosticShakeProvider>
                </SecandaProvider>
              </ScheduleProvider>
            </AcademicCacheProvider>
          </SessionProvider>
        </QueryClientProvider>
      </GestureHandlerRootView>
    </DiagnosticErrorBoundary>
  );
}
