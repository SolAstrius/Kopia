import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { randomUUID } from "expo-crypto";
import {
  AppState,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SendHorizontal } from "@sketchyicons/react-native";
import { ApiError, campusNetApi } from "@/api/client";
import type { ChatMessage, Confession } from "@/api/types";
import { useSession } from "@/auth/use-session";
import { sessionStorage } from "@/auth/session-storage";
import { cacheStorage } from "@/cache/cache-storage";
import { parseSocialCache, serializeSocialCache, socialCacheKey, type FeedPage } from "@/cache/social-cache";
import { DrawnButton } from "@/components/drawn-button";
import { SketchFrame } from "@/components/drawably-native";
import { SketchCard, SketchChip } from "@/components/sketch-components";
import { EmptyState } from "@/components/feedback";
import { ScreenHeading } from "@/components/screen-heading";
import { colors, fonts, spacing } from "@/theme/tokens";
import { initials } from "@/utils/format";
type Room = "global" | "confessions";
type Post = { room: Room; body: string; requestId: string; owner: string; token: string; replyToId?: string };
function time(value: string) {
  return new Date(value).toLocaleString("en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
export default function ChatRoute() {
  const { sessionToken, user } = useSession();
  const owner = user?.userId ?? user?.username ?? "";
  const currentOwner = useRef("");
  const insets = useSafeAreaInsets(),
    client = useQueryClient();
  const [room, setRoom] = useState<Room>("global");
  const [anonymousToken, setAnonymousToken] = useState<string | null>(null);
  useEffect(() => {
    if (room !== "confessions" || sessionToken) return;
    let active = true;
    void (async () => {
      const stored = await sessionStorage.readConfessionsSession();
      if (stored) {
        if (active) setAnonymousToken(stored);
        return;
      }
      const created = await campusNetApi.anonymousConfessionSession();
      if (!active) return;
      await sessionStorage.writeConfessionsSession(created.data.token);
      if (active) setAnonymousToken(created.data.token);
    })().catch(() => undefined);
    return () => {
      active = false;
    };
  }, [room, sessionToken]);
  const requestToken = room === "confessions" ? (sessionToken ?? anonymousToken) : sessionToken;
  const socialOwner = owner || (!sessionToken && anonymousToken ? "anonymous" : "");
  currentOwner.current = socialOwner;
  const [appActive, setAppActive] = useState(AppState.currentState !== "background");
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => setAppActive(state === "active"));
    return () => listener.remove();
  }, []);
  const [drafts, setDrafts] = useState({ global: "", confessions: "" });
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [composerHeight, setComposerHeight] = useState(48);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () =>
      setKeyboardOpen(true),
    );
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () =>
      setKeyboardOpen(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  // Native tabs already contribute their height to the bottom safe-area inset.
  const composerBottom =
    Platform.OS === "android" || Platform.OS === "web" || keyboardOpen ? 10 : Math.max(insets.bottom + 10, 68);
  const list = useRef<FlatList<ChatMessage | Confession>>(null);
  const followLatest = useRef(true);
  useEffect(() => {
    followLatest.current = true;
    setComposerHeight(48);
    setReplyingTo(null);
  }, [room, socialOwner]);
  const requests = useRef<Partial<Record<Room, { body: string; id: string }>>>({});
  useEffect(() => {
    setDrafts({ global: "", confessions: "" });
    requests.current = {};
  }, [socialOwner]);
  const cacheKey = socialCacheKey(socialOwner, room);
  const queryKey = useMemo(() => ["social", socialOwner, room], [socialOwner, room]);
  useEffect(() => {
    let active = true;
    if (!socialOwner) return;
    void cacheStorage
      .getItem(cacheKey)
      .then((raw) => {
        if (!active) return;
        const saved = parseSocialCache(raw);
        if (saved?.owner === socialOwner && !client.getQueryData(queryKey))
          client.setQueryData(queryKey, saved.data, { updatedAt: saved.updatedAt });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [cacheKey, client, queryKey, socialOwner]);
  const query = useInfiniteQuery({
    queryKey,
    enabled: !!requestToken && !!socialOwner,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }): Promise<FeedPage> => {
      const { data, nextCursor } = await (room === "global"
        ? campusNetApi.chat(requestToken!, pageParam, signal)
        : campusNetApi.confessions(requestToken!, pageParam, signal));
      return { data, nextCursor };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: appActive ? 12000 : false,
    refetchOnMount: "always",
    retry: 1,
  });
  const refetchFeed = query.refetch;
  useFocusEffect(
    useCallback(() => {
      if (!requestToken || !socialOwner) return;
      void refetchFeed({ cancelRefetch: false });
    }, [refetchFeed, requestToken, socialOwner]),
  );
  useEffect(() => {
    if (query.data)
      void cacheStorage
        .setItem(
          cacheKey,
          serializeSocialCache({ owner: socialOwner, data: query.data, updatedAt: query.dataUpdatedAt }),
        )
        .catch(() => undefined);
  }, [cacheKey, query.data, query.dataUpdatedAt, socialOwner]);
  useEffect(() => {
    if (
      room === "confessions" &&
      !sessionToken &&
      anonymousToken &&
      query.error instanceof ApiError &&
      query.error.status === 401
    ) {
      void sessionStorage.clearConfessionsSession();
      setAnonymousToken(null);
    }
  }, [anonymousToken, query.error, room, sessionToken]);
  const post = useMutation({
    mutationFn: async (value: Post): Promise<{ data: ChatMessage | Confession; sessionToken: string }> =>
      value.room === "global"
        ? campusNetApi.sendChat(value.token, value.body, value.requestId, value.replyToId)
        : campusNetApi.postConfession(value.token, value.body, value.requestId),
    onSuccess: (result, value) => {
      if (currentOwner.current !== value.owner) return;
      client.setQueryData<InfiniteData<FeedPage>>(["social", value.owner, value.room], (current) => {
        if (!current)
          return {
            pages: [{ data: [result.data], nextCursor: null }],
            pageParams: [undefined],
          };
        if (current.pages.some((page) => page.data.some((item) => item.id === result.data.id))) return current;
        return {
          ...current,
          pages: current.pages.map((page, index) =>
            index
              ? page
              : { ...page, data: value.room === "global" ? [...page.data, result.data] : [result.data, ...page.data] },
          ),
        };
      });
      if (value.room === room) followLatest.current = true;
      setReplyingTo(null);
      setDrafts((current) => (current[value.room].trim() === value.body ? { ...current, [value.room]: "" } : current));
      delete requests.current[value.room];
      void client.invalidateQueries({ queryKey: ["social", value.owner, value.room] });
    },
  });
  const send = () => {
    const body = drafts[room].trim();
    if (!body || !requestToken || post.isPending) return;
    const previous = requests.current[room];
    const id = previous?.body === body ? previous.id : randomUUID();
    requests.current[room] = { body, id };
    post.mutate({
      body,
      room,
      requestId: id,
      owner: socialOwner,
      token: requestToken,
      replyToId: room === "global" ? replyingTo?.id : undefined,
    });
  };
  const vote = useMutation({
    mutationFn: ({ id, value }: { id: string; value: -1 | 0 | 1 }) => {
      if (!requestToken) throw new Error("Confessions is still opening.");
      return campusNetApi.voteConfession(requestToken, id, value);
    },
    onSuccess: (result) =>
      client.setQueriesData<InfiniteData<FeedPage>>({ queryKey: ["social", socialOwner, "confessions"] }, (current) =>
        current
          ? {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                data: page.data.map((item) => (item.id === result.data.id ? result.data : item)),
              })),
            }
          : current,
      ),
  });
  const rows = useMemo(() => {
    const pages = query.data?.pages ?? [];
    const items = (room === "global" ? [...pages].reverse() : pages).flatMap((p) => p.data);
    return [...new Map(items.map((item) => [item.id, item])).values()];
  }, [query.data, room]);
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.screen}
      keyboardVerticalOffset={0}
    >
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + spacing.screenTop,
            paddingLeft: insets.left + spacing.screenGutter,
            paddingRight: insets.right + spacing.screenGutter,
          },
        ]}
      >
        <ScreenHeading
          title={room === "global" ? "chat" : "confessions"}
          subtitle={room === "global" ? undefined : "Post anonymously"}
        />
        <View style={styles.roomTabs}>
          <SketchChip
            active={room === "global"}
            label="Uni-wide"
            seed={521}
            onPress={() => {
              setRoom("global");
              post.reset();
            }}
          />
          <SketchChip
            active={room === "confessions"}
            label="Confessions"
            seed={541}
            onPress={() => {
              setRoom("confessions");
              post.reset();
            }}
          />
        </View>
      </View>
      {room === "global" && !sessionToken ? (
        <View style={styles.guest}>
          <EmptyState
            title="Connect CampusNet to join the chat"
            detail="You can read and post in Confessions as a guest."
          />
          <DrawnButton label="Connect CampusNet" onPress={() => router.push("/login")} />
        </View>
      ) : (
        <>
          {query.isError ? (
            <View style={{ paddingHorizontal: spacing.screenGutter, paddingBottom: 8 }}>
              <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted }}>
                Could not update the feed. {rows.length ? "Showing saved messages." : "Pull to try again."}
              </Text>
            </View>
          ) : null}
          <FlatList
            ref={list}
            key={`${owner}:${room}`}
            data={rows}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentInsetAdjustmentBehavior="never"
            automaticallyAdjustKeyboardInsets={false}
            contentContainerStyle={{
              paddingHorizontal: spacing.screenGutter,
              paddingTop: 8,
              paddingBottom: 12,
              flexGrow: 1,
              justifyContent: room === "global" ? "flex-end" : undefined,
            }}
            style={{ flex: 1 }}
            refreshing={query.isRefetching && !rows.length}
            onRefresh={() => void query.refetch()}
            removeClippedSubviews={false}
            onContentSizeChange={() => {
              if (room === "global" && followLatest.current)
                requestAnimationFrame(() => list.current?.scrollToEnd({ animated: false }));
            }}
            onLayout={() => {
              if (room === "global" && followLatest.current)
                requestAnimationFrame(() => list.current?.scrollToEnd({ animated: false }));
            }}
            onScroll={(event) => {
              const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
              followLatest.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 120;
            }}
            scrollEventThrottle={100}
            ListEmptyComponent={
              <Text
                style={{
                  fontFamily: fonts.regular,
                  fontSize: 14,
                  lineHeight: 20,
                  color: colors.muted,
                  paddingVertical: 16,
                }}
              >
                {room === "confessions" && !requestToken
                  ? "Opening Confessions…"
                  : query.isPending
                    ? "Loading messages…"
                    : room === "global"
                      ? "No messages yet. Say hello."
                      : "No confessions yet."}
              </Text>
            }
            ListHeaderComponent={
              room === "global" && query.hasNextPage ? (
                <DrawnButton
                  label={query.isFetchingNextPage ? "Loading…" : "Older messages"}
                  variant="quiet"
                  disabled={query.isFetchingNextPage}
                  onPress={() => {
                    followLatest.current = false;
                    void query.fetchNextPage();
                  }}
                />
              ) : null
            }
            ListFooterComponent={
              room === "confessions" && query.hasNextPage ? (
                <DrawnButton
                  label={query.isFetchingNextPage ? "Loading…" : "Older posts"}
                  variant="quiet"
                  disabled={query.isFetchingNextPage}
                  onPress={() => void query.fetchNextPage()}
                />
              ) : null
            }
            renderItem={({ item }) =>
              room === "global" ? (
                <Message message={item as ChatMessage} onReply={() => setReplyingTo(item as ChatMessage)} />
              ) : (
                <ConfessionCard item={item as Confession} onVote={(value) => vote.mutate({ id: item.id, value })} />
              )
            }
          />
          <View style={[styles.composer, { paddingBottom: composerBottom }]}>
            {post.isError ? (
              <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.error }}>
                Couldn’t send. Tap send to retry.
              </Text>
            ) : null}
            {replyingTo ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  borderLeftWidth: 3,
                  borderLeftColor: colors.blue,
                  paddingLeft: 10,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 11, color: colors.blue }}>
                    Replying to {replyingTo.authorName}
                  </Text>
                  <Text numberOfLines={1} style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted }}>
                    {replyingTo.body}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cancel reply"
                  style={styles.cancelReply}
                  onPress={() => setReplyingTo(null)}
                >
                  <Text style={{ fontSize: 20, color: colors.muted }}>×</Text>
                </Pressable>
              </View>
            ) : null}
            <View style={styles.composerRow}>
              <View style={[styles.inputShell, { height: composerHeight }]}>
                <SketchFrame fill={colors.surface} radius={999} seed={601} stroke={colors.line} strokeWidth={1.2} />
                <TextInput
                  value={drafts[room]}
                  onChangeText={(body) => setDrafts((current) => ({ ...current, [room]: body }))}
                  multiline
                  maxLength={1000}
                  accessibilityLabel={room === "global" ? "Message the campus" : "Anonymous confession"}
                  placeholder={room === "global" ? "message the campus…" : "write anonymously…"}
                  placeholderTextColor={colors.metaOnMarker}
                  onContentSizeChange={(e) =>
                    setComposerHeight(drafts[room] ? Math.max(48, Math.min(120, e.nativeEvent.contentSize.height)) : 48)
                  }
                  style={styles.input}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={post.isPending ? "Sending" : "Send message"}
                disabled={post.isPending || !requestToken || !drafts[room].trim()}
                onPress={send}
                style={[
                  styles.sendButton,
                  { opacity: post.isPending || !requestToken || !drafts[room].trim() ? 0.35 : 1 },
                ]}
              >
                <SketchFrame
                  shape="circle"
                  treatment="solid"
                  fill={colors.bluePressed}
                  stroke={colors.bluePressed}
                  seed={617}
                />
                <SendHorizontal color="white" size={23} strokeWidth={2.2} />
              </Pressable>
            </View>
          </View>
        </>
      )}
    </KeyboardAvoidingView>
  );
}
function Message({ message, onReply }: { message: ChatMessage; onReply: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Reply to this message"
      onPress={onReply}
      style={{
        flexDirection: "row",
        justifyContent: message.mine ? "flex-end" : "flex-start",
        alignItems: "flex-end",
        gap: 8,
        marginVertical: 5,
      }}
    >
      {!message.mine ? (
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            backgroundColor: colors.surface,
            alignItems: "center",
            justifyContent: "center",
            position: "relative",
          }}
        >
          <SketchFrame
            shape="circle"
            fill={colors.surface}
            inset={3}
            seed={293}
            stroke={colors.line}
            strokeWidth={1.2}
          />
          <Text style={{ fontFamily: fonts.semibold, fontSize: 11, color: colors.blue }}>
            {initials(message.authorName)}
          </Text>
        </View>
      ) : null}
      <View style={{ maxWidth: "82%", alignItems: message.mine ? "flex-end" : "flex-start", gap: 4 }}>
        {/* One line: long author names truncate instead of wrapping (Android clipped the wrapped time). */}
        <View style={{ flexDirection: "row", maxWidth: "100%" }}>
          {message.mine ? null : (
            <Text numberOfLines={1} style={[styles.meta, { flexShrink: 1 }]}>
              {message.authorName} ·{" "}
            </Text>
          )}
          <Text numberOfLines={1} style={styles.meta}>
            {time(message.createdAt)}
          </Text>
        </View>
        <View style={[styles.messageBubble, { backgroundColor: message.mine ? colors.marker : colors.surface }]}>
          <SketchFrame
            fill={message.mine ? colors.marker : colors.surface}
            radius={16}
            inset={3}
            seed={message.id.charCodeAt(0) + 311}
            stroke={message.mine ? colors.blue : colors.line}
            strokeWidth={1.2}
            treatment={message.mine ? "scribble" : "outline"}
          />
          {message.replyTo ? (
            <View style={{ borderLeftWidth: 2.5, borderLeftColor: colors.blue, paddingLeft: 9, marginBottom: 7 }}>
              <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 13.5, color: colors.blue }}>
                {message.replyTo.authorName}
              </Text>
              <Text numberOfLines={2} style={{ fontFamily: fonts.serif, fontSize: 15.5, color: colors.metaOnMarker }}>
                {message.replyTo.body}
              </Text>
            </View>
          ) : null}
          <Text selectable style={{ fontFamily: fonts.regular, fontSize: 15.5, lineHeight: 21, color: colors.ink }}>
            {message.body}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}
function ConfessionCard({ item, onVote }: { item: Confession; onVote: (value: -1 | 0 | 1) => void }) {
  return (
    <SketchCard seed={701 + item.number * 13} style={styles.confessionCard}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
        <Text selectable style={{ fontFamily: fonts.semibold, fontSize: 13, color: colors.blue }}>
          #{item.number}
        </Text>
        <Text style={{ fontFamily: fonts.serif, fontSize: 15.5, color: colors.metaOnMarker }}>
          {time(item.createdAt)}
        </Text>
      </View>
      <Text selectable style={{ fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: colors.ink }}>
        {item.body}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <VoteButton label="↑" active={item.myVote === 1} onPress={() => onVote(item.myVote === 1 ? 0 : 1)} />
        <Text
          style={{
            fontFamily: fonts.semibold,
            fontSize: 15,
            minWidth: 20,
            textAlign: "center",
            color: item.score < 0 ? colors.error : colors.ink,
          }}
        >
          {item.score}
        </Text>
        <VoteButton label="↓" active={item.myVote === -1} onPress={() => onVote(item.myVote === -1 ? 0 : -1)} />
      </View>
    </SketchCard>
  );
}
function VoteButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label === "↑" ? "Upvote" : "Downvote"}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={styles.voteButton}
    >
      <SketchFrame
        fill={colors.marker}
        radius={15}
        seed={label === "↑" ? 809 : 827}
        stroke={active ? colors.blue : colors.lineStrong}
        strokeWidth={active ? 1.4 : 1.1}
        treatment={active ? "scribble" : "outline"}
      />
      <Text style={{ fontFamily: fonts.semibold, fontSize: 18, color: active ? colors.blue : colors.muted }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = {
  screen: { flex: 1, backgroundColor: colors.paper },
  header: { paddingBottom: 8, gap: spacing.sectionGap, borderBottomWidth: 1, borderBottomColor: colors.divider },
  guest: { padding: spacing.screenGutter, gap: spacing.sectionGap },
  meta: { fontFamily: fonts.serif, fontSize: 15.5, color: colors.metaOnMarker },
  roomTabs: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8 },
  composer: {
    paddingHorizontal: spacing.screenGutter,
    paddingTop: 8,
    backgroundColor: colors.paper,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  cancelReply: {
    minWidth: spacing.touchTarget,
    minHeight: spacing.touchTarget,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  composerRow: { flexDirection: "row" as const, gap: 10, alignItems: "flex-end" as const },
  inputShell: { flex: 1, position: "relative" as const, backgroundColor: colors.surface, borderRadius: 999 },
  input: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 12,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.ink,
    textAlignVertical: "top" as const,
  },
  sendButton: {
    width: 48,
    height: 48,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    position: "relative" as const,
    backgroundColor: colors.bluePressed,
    borderRadius: 24,
  },
  messageBubble: {
    position: "relative" as const,
    paddingHorizontal: 15,
    paddingVertical: 11,
    minWidth: 44,
    borderRadius: 19,
  },
  confessionCard: {
    paddingHorizontal: 18,
    paddingVertical: 15,
    marginBottom: 10,
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: 23,
  },
  voteButton: {
    minWidth: spacing.touchTarget,
    height: spacing.touchTarget,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    position: "relative" as const,
  },
};
