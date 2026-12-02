import { useCampusNetAvailability } from "@/api/use-campusnet-availability";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "expo-router";
import { Pressable, RefreshControl, Text, View } from "react-native";
import { academicKey } from "@/cache/academic-cache";
import { useAcademicCache } from "@/cache/academic-cache-provider";
import { CacheStatus } from "@/cache/cache-status";
import { ApiError, campusNetApi } from "@/api/client";
import { useSession } from "@/auth/use-session";
import { EmptyState, ErrorState, LoadingState } from "@/components/feedback";
import { CampusNetConnectState } from "@/components/campusnet-connect-state";
import { SketchUnderline } from "@/components/drawably-native";
import { PaperScreen } from "@/components/paper-screen";
import { ScreenHeading } from "@/components/screen-heading";
import { colors, fonts } from "@/theme/tokens";

export default function CoursesRoute() {
  const { unavailable } = useCampusNetAvailability();
  const { sessionToken, rotateSession, signOut, isBootstrapping } = useSession();
  const { owner, ready } = useAcademicCache();
  const query = useQuery({
    queryKey: academicKey(owner, "courses"),
    enabled: Boolean(sessionToken) && ready,
    staleTime: 5 * 60_000,
    gcTime: 24 * 60 * 60_000,
    refetchOnMount: "always",
    queryFn: async ({ signal }) => {
      const envelope = await campusNetApi.courses(sessionToken!, signal);
      if (signal.aborted) throw new Error("Courses request cancelled.");
      await rotateSession(envelope.sessionToken);
      return envelope.data;
    },
  });

  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401) void signOut();
  }, [query.error, signOut]);
  if (isBootstrapping)
    return (
      <PaperScreen>
        <LoadingState label="Restoring courses…" />
      </PaperScreen>
    );
  if (!sessionToken) return <CampusNetConnectState feature="your courses" />;

  return (
    <PaperScreen
      refreshControl={
        <RefreshControl
          refreshing={query.isRefetching && !unavailable}
          onRefresh={() => void query.refetch()}
          tintColor={colors.blue}
        />
      }
    >
      <ScreenHeading eyebrow="study" title="Courses" action={<BackLink />} />
      <CacheStatus query={query} />
      {unavailable && query.data === undefined ? (
        <Text style={{ color: colors.muted, fontFamily: fonts.regular, fontSize: 13, paddingVertical: 20 }}>
          No saved data for this selection. Check again later.
        </Text>
      ) : null}
      {query.isPending && !unavailable ? <LoadingState label="Loading your courses…" /> : null}
      {query.isError && !query.data && !unavailable ? (
        <ErrorState
          message={query.error instanceof Error ? query.error.message : "Courses could not be loaded."}
          retry={() => void query.refetch()}
        />
      ) : null}
      {query.isSuccess && query.data.length === 0 ? (
        <EmptyState title="No courses found" detail="CampusNet returned an empty course list for this account." />
      ) : null}
      {query.data?.map((course) => (
        <View key={course.id} style={{ paddingVertical: 15, gap: 4 }}>
          <Text selectable style={{ color: colors.ink, fontFamily: fonts.semibold, fontSize: 15.5 }}>
            {course.title}
          </Text>
          <Text selectable style={{ color: colors.muted, fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 18 }}>
            {[course.code, course.term, course.status, course.credits != null ? `${course.credits} ECTS` : null]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <SketchUnderline
            color={colors.lineStrong}
            seed={Number.parseInt(course.id.slice(0, 6), 16) || 43}
            style={{ marginBottom: -8, marginTop: 5 }}
          />
        </View>
      ))}
    </PaperScreen>
  );
}

function BackLink() {
  return (
    <Link href="/study" asChild>
      <Pressable>
        <Text selectable style={{ color: colors.blue, fontFamily: fonts.semibold, fontSize: 13 }}>
          Schedule
        </Text>
      </Pressable>
    </Link>
  );
}
