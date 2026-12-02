import { Redirect, useLocalSearchParams } from "expo-router";
export default function ResultsRedirect() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  return <Redirect href={{ pathname: "/study", params: { view: "results", ...(section ? { section } : {}) } }} />;
}
