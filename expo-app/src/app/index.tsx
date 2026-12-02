import { Redirect } from "expo-router";
import { View } from "react-native";
import { useSession } from "@/auth/use-session";
import { useSecanda } from "@/secanda/use-secanda";
import { LoadingState } from "@/components/feedback";
import { colors } from "@/theme/tokens";

export default function IndexRoute() {
  const { isAuthenticated, isGuest, isBootstrapping } = useSession();
  const secanda = useSecanda();
  if (isBootstrapping || (isAuthenticated && secanda.isRestoring)) {
    return (
      <View style={{ flex: 1, justifyContent: "center", backgroundColor: colors.paper }}>
        <LoadingState label={isBootstrapping ? "Connecting to CampusNet…" : "Opening wallet…"} />
      </View>
    );
  }
  return <Redirect href={isAuthenticated || isGuest ? "/home" : "/login"} />;
}
