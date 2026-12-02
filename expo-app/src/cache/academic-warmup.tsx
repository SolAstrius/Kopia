import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/auth/use-session";
import { useAcademicCache } from "./academic-cache-provider";
import { academicKey } from "./academic-cache";
import { campusNetApi } from "@/api/client";
// Warm all result sections and course data after login, even if the user only opens Schedule.
export function AcademicWarmup() {
  const { sessionToken } = useSession();
  const { ready, owner } = useAcademicCache();
  useQuery({
    queryKey: academicKey(owner, "results", "default"),
    enabled: ready && Boolean(sessionToken),
    staleTime: 300_000,
    gcTime: 86_400_000,
    queryFn: async ({ signal }) => (await campusNetApi.results(sessionToken!, undefined, signal)).data,
  });
  useQuery({
    queryKey: academicKey(owner, "courses"),
    enabled: ready && Boolean(sessionToken),
    staleTime: 300_000,
    gcTime: 86_400_000,
    queryFn: async ({ signal }) => (await campusNetApi.courses(sessionToken!, signal)).data,
  });
  return null;
}
