import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon, SidebarRow } from "@getpaseo/plugin/client/ui";
import React from "react";
import { Text, View } from "react-native";
import { useProgressLanguage } from "./language";
import { OVERVIEW_SCREEN_ID, useOverview } from "./overview-query";

// Sidebar row showing the host-wide count of open questions and stuck items.
// Shares its batched React Query with the Overview screen so polling stays a single RPC.
export function OverviewSidebarItem(props: PluginSidebarItemProps) {
  const { theme, host, currentScreen, openScreen } = props;
  const { messages: m } = useProgressLanguage();
  const { query } = useOverview(host.id);
  const colors = theme.colors;
  const questions = query.data?.totalQuestions ?? 0;
  const stuck = query.data?.totalStuck ?? 0;
  const trailing =
    questions > 0 || stuck > 0 ? (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        {questions > 0 ? (
          <View
            style={{
              backgroundColor: colors.accent,
              borderRadius: 999,
              paddingHorizontal: 6,
              paddingVertical: 1,
              minWidth: 20,
              alignItems: "center",
            }}
          >
            <Text style={{ color: colors.accentForeground, fontSize: 11, lineHeight: 15, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
              {questions}
            </Text>
          </View>
        ) : null}
        {stuck > 0 ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 3,
              backgroundColor: colors.statusDanger,
              borderRadius: 999,
              paddingHorizontal: 6,
              paddingVertical: 1,
            }}
          >
            <Icon name="OctagonAlert" size={10} color={colors.accentForeground} />
            <Text style={{ color: colors.accentForeground, fontSize: 11, lineHeight: 15, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
              {stuck}
            </Text>
          </View>
        ) : null}
      </View>
    ) : undefined;

  return (
    <SidebarRow
      icon="ListChecks"
      label={m.overviewTitle}
      active={currentScreen?.screenId === OVERVIEW_SCREEN_ID}
      onPress={() => openScreen({ screenId: OVERVIEW_SCREEN_ID })}
      trailing={trailing}
    />
  );
}
