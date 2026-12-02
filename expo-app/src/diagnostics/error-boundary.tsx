import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { diagnostics } from "./client-log";

export class DiagnosticErrorBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    diagnostics.record("error", "react-render", "React component stack", { componentStack: info.componentStack });
    diagnostics.capture(error, "react-render", true);
  }

  render() {
    if (this.state.failed) {
      return (
        <View style={styles.screen}>
          <Text style={styles.title}>KOPIA needs a restart</Text>
          <Text style={styles.body}>
            The error was saved securely and will be sent after you sign in and reconnect.
          </Text>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, backgroundColor: "#fff" },
  title: { fontSize: 24, fontWeight: "700", color: "#0b1b38", textAlign: "center" },
  body: { marginTop: 12, fontSize: 16, lineHeight: 23, color: "#64748b", textAlign: "center" },
});
