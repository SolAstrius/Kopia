import { useLocalSearchParams, useRouter } from "expo-router";
import { AcademicCalendarScreen } from "@/campus/academic-calendar-screen";
import { CampusEventsScreen } from "@/campus/campus-events-screen";
import { FoodScreen } from "@/campus/food-screen";
import { campusResource } from "@/campus/resources";
import { TransportScreen } from "@/campus/transport-screen";
import { DetailScreen } from "@/components/detail-screen";
import { EmptyState } from "@/components/feedback";

export default function CampusResourceScreen() {
  const { id, venue } = useLocalSearchParams<{ id?: string | string[]; venue?: string | string[] }>();
  const resource = campusResource(Array.isArray(id) ? id[0] : id);
  const router = useRouter();
  const onBack = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/campus"));

  if (!resource) {
    return (
      <DetailScreen title="campus" onBack={onBack}>
        <EmptyState title="Resource not found" detail="Go back to Campus to choose a different resource." />
      </DetailScreen>
    );
  }
  if (resource.id === "calendar") return <AcademicCalendarScreen onBack={onBack} />;
  if (resource.id === "transport") return <TransportScreen onBack={onBack} />;
  if (resource.id === "events") return <CampusEventsScreen onBack={onBack} />;
  if (resource.id === "food")
    return <FoodScreen onBack={onBack} initialVenue={Array.isArray(venue) ? venue[0] : venue} />;
  return null;
}
