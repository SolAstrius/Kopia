import { AcademicCacheStore } from "@/cache/academic-cache";
import { cacheStorage } from "@/cache/cache-storage";
export const academicCache = new AcademicCacheStore(cacheStorage);
