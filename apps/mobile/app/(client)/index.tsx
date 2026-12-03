// Find a professional (FR-04). Light list for slow networks: 12 per page, load more on demand.
import type { Paginated, ProfessionalCardDto } from "@healconnect/shared";
import { useInfiniteQuery } from "@tanstack/react-query";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { ProCard } from "../../src/components/ProCard";
import { Button, Chip, Empty, Input, Loading, Screen, Title } from "../../src/components/ui";
import { api } from "../../src/lib/api";

const TYPES = ["PSYCHIATRIST", "CLINICAL_PSYCHOLOGIST", "COUNSELOR"] as const;

export default function FindScreen() {
  const { t, i18n } = useTranslation();
  const [q, setQ] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [type, setType] = React.useState<string | null>(null);
  const list = useInfiniteQuery({
    queryKey: ["find", query, type, i18n.language],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api.get<Paginated<ProfessionalCardDto>>("/professionals", {
        q: query || undefined,
        type: type ?? undefined,
        page: pageParam,
        pageSize: 12,
      }),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Screen>
      <Title>{t("find.title")}</Title>
      <Input
        label={t("mobile.search")}
        value={q}
        onChangeText={setQ}
        returnKeyType="search"
        onSubmitEditing={() => setQuery(q.trim())}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {TYPES.map((ty) => (
          <Chip
            key={ty}
            label={t(`types.${ty}`)}
            selected={type === ty}
            onPress={() => setType(type === ty ? null : ty)}
          />
        ))}
      </ScrollView>
      {list.isLoading ? (
        <Loading label={t("common.loading")} />
      ) : items.length === 0 ? (
        <Empty title={t("find.emptyTitle")} body={t("find.emptyBody")} />
      ) : (
        <View style={{ gap: 12 }}>
          {items.map((p) => (
            <ProCard key={p.id} p={p} />
          ))}
          {list.hasNextPage && (
            <Button
              title={t("find.loadMore")}
              variant="secondary"
              loading={list.isFetchingNextPage}
              onPress={() => void list.fetchNextPage()}
            />
          )}
        </View>
      )}
    </Screen>
  );
}
