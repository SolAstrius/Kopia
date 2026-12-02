import type { ScrollViewProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CampusPageHeader, type CampusHeaderAction } from "@/components/campus-page-header";
import { PaperScreen } from "@/components/paper-screen";
import { colors } from "@/theme/tokens";

type DetailScreenProps = Pick<ScrollViewProps, "children" | "refreshControl"> & {
  title: string;
  subtitle?: string;
  onBack: () => void;
  action?: CampusHeaderAction;
};

export function DetailScreen({ title, subtitle, onBack, action, refreshControl, children }: DetailScreenProps) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <CampusPageHeader title={title} subtitle={subtitle} onBack={onBack} action={action} />
      <PaperScreen layout="section" refreshControl={refreshControl}>
        {children}
      </PaperScreen>
    </SafeAreaView>
  );
}
