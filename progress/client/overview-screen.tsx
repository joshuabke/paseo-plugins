import { type PluginScreenProps, useWorkspace } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import type { Question, StuckItem } from "../shared/dashboard";
import type { WorkspaceOverview } from "../shared/rpc";
import { type Attachment, useAttachmentOpener } from "./attachments";
import { StackedDialog } from "./dialog-stack";
import { errorText } from "./errors";
import { useProgressLanguage } from "./language";
import { PressScale } from "./motion";
import { sortOverviewWorkspaces, useOverview } from "./overview-query";
import { galleryFiles } from "./preview";
import { QuestionDetail, QuestionState, useCopy } from "./questions";
import { PressableRow } from "./row";
import { raised } from "./surfaces";
import { When } from "./when";

type Colors = PluginScreenProps["theme"]["colors"];
type Filter = "all" | "questions" | "stuck";

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function OverviewScreen(
  props: PluginScreenProps & {
    openPanel(workspaceId: string): void;
    openSettings(): void;
  },
) {
  const { theme, host, layout, navigation, openPanel, openSettings } = props;
  const { messages: m } = useProgressLanguage();
  const colors = theme.colors;
  const { query, workspaceCount } = useOverview(host.id);
  const now = useNow(15_000);
  const [filter, setFilter] = useState<Filter>("all");

  const totalQuestions = query.data?.totalQuestions ?? 0;
  const totalStuck = query.data?.totalStuck ?? 0;

  const entries = useMemo(() => {
    const raw = query.data?.workspaces ?? [];
    const sorted = sortOverviewWorkspaces(raw);
    if (filter === "questions") return sorted.filter((entry) => entry.questions.length > 0);
    if (filter === "stuck") return sorted.filter((entry) => entry.stuck.length > 0);
    return sorted;
  }, [query.data, filter]);

  const showFilter = totalQuestions > 0 && totalStuck > 0;
  const activeFilter: Filter = showFilter ? filter : "all";

  const openWorkspaceProgress = (workspaceId: string) => {
    navigation?.openWorkspace({ workspaceId });
    openPanel(workspaceId);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 12 : 20, paddingBottom: 32, alignItems: "center" }}
    >
      <View style={{ width: "100%", maxWidth: 860, gap: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 18, lineHeight: 24, fontWeight: "600" }}>
              {m.overviewTitle}
            </Text>
            {totalQuestions > 0 ? (
              <View
                style={{
                  backgroundColor: colors.accent,
                  borderRadius: 999,
                  paddingHorizontal: 9,
                  paddingVertical: 2,
                }}
              >
                <Text style={{ color: colors.accentForeground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>
                  {m.questionsWaiting(totalQuestions)}
                </Text>
              </View>
            ) : null}
            {totalStuck > 0 ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  backgroundColor: colors.statusDanger,
                  borderRadius: 999,
                  paddingHorizontal: 9,
                  paddingVertical: 2,
                }}
              >
                <Icon name="OctagonAlert" size={12} color={colors.accentForeground} />
                <Text style={{ color: colors.accentForeground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.stuckCount(totalStuck)}</Text>
              </View>
            ) : null}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {showFilter ? (
              <View style={{ flexDirection: "row", gap: 4, backgroundColor: colors.surface1, padding: 2, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}>
                {(
                  [
                    ["all", m.overviewAll],
                    ["questions", m.questions],
                    ["stuck", m.stuck],
                  ] as const
                ).map(([value, label]) => {
                  const selected = activeFilter === value;
                  return (
                    <PressScale
                      key={value}
                      accessibilityRole="tab"
                      aria-selected={selected}
                      onPress={() => setFilter(value)}
                      style={({ pressed }) => ({
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 6,
                        backgroundColor: selected ? colors.surface2 : pressed ? colors.surface2 : "transparent",
                      })}
                    >
                      <Text style={{ color: selected ? colors.foreground : colors.foregroundMuted, fontSize: 12, lineHeight: 16, fontWeight: selected ? "600" : "400" }}>
                        {label}
                      </Text>
                    </PressScale>
                  );
                })}
              </View>
            ) : null}
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={m.openSettings}
              onPress={openSettings}
              style={({ pressed }) => ({
                width: 28,
                height: 28,
                borderRadius: 6,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: pressed ? colors.surface2 : colors.surface1,
                ...raised(colors),
              })}
            >
              <Icon name="Settings" size={14} color={colors.foregroundMuted} />
            </PressScale>
          </View>
        </View>

        {query.isPending && workspaceCount > 0 ? (
          <ActivityIndicator color={colors.foregroundMuted} accessibilityLabel={m.loadingProgress} style={{ padding: 20 }} />
        ) : null}

        {query.error ? (
          <Text accessibilityRole="alert" selectable style={{ color: colors.statusDanger, fontSize: 13, lineHeight: 18 }}>
            {m.readProgressError(errorText(query.error, m.unknownError))}
          </Text>
        ) : null}

        {!query.isPending && !query.error && entries.length === 0 ? (
          <View
            style={{
              padding: 24,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface1,
              alignItems: "center",
              gap: 8,
            }}
          >
            <Icon name="ListChecks" size={22} color={colors.foregroundMuted} />
            <Text style={{ color: colors.foregroundMuted, fontSize: 13, lineHeight: 19, textAlign: "center" }}>{m.overviewEmpty}</Text>
          </View>
        ) : null}

        {entries.map((entry) => (
          <WorkspaceOverviewCard
            key={entry.workspaceId}
            colors={colors}
            entry={entry}
            filter={activeFilter}
            now={now}
            navigation={navigation}
            onOpenWorkspace={() => openWorkspaceProgress(entry.workspaceId)}
          />
        ))}
      </View>
    </ScrollView>
  );
}

function WorkspaceOverviewCard({
  colors,
  entry,
  filter,
  now,
  navigation,
  onOpenWorkspace,
}: {
  colors: Colors;
  entry: WorkspaceOverview;
  filter: Filter;
  now: number;
  navigation: PluginScreenProps["navigation"];
  onOpenWorkspace(): void;
}) {
  const { messages: m } = useProgressLanguage();
  const copy = useCopy();
  const workspace = useWorkspace(entry.workspaceId);
  const workspaceTitle = workspace?.title?.trim() || workspace?.name || undefined;
  const projectDisplayName = workspace?.projectDisplayName;
  const [previewing, setPreviewing] = useState<{ attachment: Attachment; group: Attachment[] } | null>(null);
  const group = useRef<Attachment[]>([]);
  const opener = useAttachmentOpener({
    workspaceId: entry.workspaceId,
    workspaceDirectory: entry.root,
    navigation,
    onPreview: (attachment) => setPreviewing({ attachment, group: galleryFiles(group.current) }),
  });

  const questions = filter === "stuck" ? [] : entry.questions;
  const stuck = filter === "questions" ? [] : entry.stuck;
  const workspaceLabel = workspaceTitle || entry.runTitle || entry.workspaceId;
  const showRunTitle = Boolean(entry.runTitle && workspaceTitle && entry.runTitle !== workspaceTitle);

  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: questions.length > 0 ? colors.accent : colors.statusDanger,
        borderRadius: 10,
        backgroundColor: colors.surface1,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 8,
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          backgroundColor: colors.surface1,
        }}
      >
        <View style={{ flex: 1, minWidth: 180, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
            {projectDisplayName ? (
              <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 16, fontWeight: "500" }}>{projectDisplayName}</Text>
            ) : null}
            {projectDisplayName ? <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 16 }}>/</Text> : null}
            <Text style={{ color: colors.foreground, fontSize: 14, lineHeight: 19, fontWeight: "600" }}>{workspaceLabel}</Text>
          </View>
          {showRunTitle ? <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 16 }}>{entry.runTitle}</Text> : null}
        </View>
        <PressScale
          accessibilityRole="button"
          onPress={onOpenWorkspace}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 6,
            backgroundColor: pressed ? colors.surface1 : colors.surface2,
            ...raised(colors),
          })}
        >
          <Icon name="PanelRight" size={12} color={colors.foreground} />
          <Text style={{ color: colors.foreground, fontSize: 12, lineHeight: 16, fontWeight: "600" }}>{m.overviewOpenWorkspace}</Text>
        </PressScale>
      </View>

      {questions.map((question, index) => (
        <OverviewQuestionBlock
          key={`${entry.workspaceId}:${question.askedAt}:${question.id}`}
          colors={colors}
          workspaceId={entry.workspaceId}
          root={entry.root}
          question={question}
          first={index === 0}
          now={now}
          navigation={navigation}
          onCopy={(answer) => void copy(question, answer)}
          onOpenAttachment={(attachment, from) => {
            group.current = from;
            void opener.open(attachment);
          }}
        />
      ))}

      {stuck.length > 0 ? (
        <View
          style={{
            borderTopWidth: questions.length > 0 ? 1 : 0,
            borderTopColor: colors.border,
            paddingHorizontal: 14,
            paddingVertical: 10,
            gap: 6,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon name="OctagonAlert" size={13} color={colors.statusDanger} />
            <Text style={{ color: colors.statusDanger, fontSize: 12, lineHeight: 17, fontWeight: "600" }}>{m.stuck}</Text>
          </View>
          {stuck.map((item) => (
            <StuckRow key={item.key} colors={colors} item={item} now={now} onPress={onOpenWorkspace} />
          ))}
        </View>
      ) : null}

      <StackedDialog
        colors={colors}
        now={now}
        onClose={() => setPreviewing(null)}
        context={{ workspaceId: entry.workspaceId, workspaceDirectory: entry.root, navigation }}
        root={previewing ? { kind: "preview", ...previewing, fullScreen: false } : null}
      />
    </View>
  );
}

function OverviewQuestionBlock({
  colors,
  workspaceId,
  root,
  question,
  first,
  now,
  navigation,
  onCopy,
  onOpenAttachment,
}: {
  colors: Colors;
  workspaceId: string;
  root: string;
  question: Question;
  first: boolean;
  now: number;
  navigation: PluginScreenProps["navigation"];
  onCopy(answer?: string): void;
  onOpenAttachment(attachment: Attachment, group: Attachment[]): void;
}) {
  const { messages: m } = useProgressLanguage();
  return (
    <View
      style={{
        borderTopWidth: first ? 0 : 1,
        borderTopColor: colors.border,
        paddingHorizontal: 14,
        paddingVertical: 12,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={m.copyQuestion(question.id)}
          onPress={() => onCopy()}
          hitSlop={6}
          outerStyle={{ alignSelf: "flex-start", marginTop: 1 }}
          style={({ pressed }) => ({
            minWidth: 34,
            alignItems: "center",
            paddingHorizontal: 6,
            borderRadius: 999,
            backgroundColor: pressed ? colors.surface1 : colors.surface2,
            ...raised(colors),
          })}
        >
          <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 17, fontWeight: "600" }}>{question.id}</Text>
        </PressScale>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text selectable style={{ color: colors.foreground, fontSize: 14, lineHeight: 20, fontWeight: "500" }}>
            {question.question}
          </Text>
          <QuestionState colors={colors} question={question} />
        </View>
        {question.agentId && navigation?.openAgent ? (
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={m.openChat}
            onPress={() => navigation.openAgent({ agentId: question.agentId! })}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              paddingHorizontal: 8,
              paddingVertical: 4,
              borderRadius: 6,
              backgroundColor: pressed ? colors.surface1 : colors.surface2,
              ...raised(colors),
            })}
          >
            <Icon name="MessageSquare" size={12} color={colors.foregroundMuted} />
            <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 15, fontWeight: "500" }}>{m.openChat}</Text>
          </PressScale>
        ) : null}
      </View>
      <QuestionDetail
        colors={colors}
        question={question}
        now={now}
        root={root}
        workspaceId={workspaceId}
        onSurface1
        onCopy={(letter) => onCopy(letter)}
        onSent={() => {}}
        onOpenAttachment={onOpenAttachment}
      />
    </View>
  );
}

function StuckRow({ colors, item, now, onPress }: { colors: Colors; item: StuckItem; now: number; onPress(): void }) {
  const { messages: m } = useProgressLanguage();
  return (
    <PressableRow
      colors={colors}
      accessibilityRole="button"
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8, paddingVertical: 4, paddingHorizontal: 6, borderRadius: 6 }}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 18, fontWeight: "500" }}>{item.title}</Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>
          {item.kind === "blocked" ? m.blockedSince(item.note, false) : `${item.reason}. ${m.flagged}`}
          <When colors={colors} iso={item.since} now={now} />
        </Text>
      </View>
      <View style={{ paddingTop: 2 }}>
        <Icon name="ChevronRight" size={14} color={colors.foregroundMuted} />
      </View>
    </PressableRow>
  );
}
