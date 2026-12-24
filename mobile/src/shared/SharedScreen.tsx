import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, useWindowDimensions, View } from 'react-native';
import { getCached, setCached, useClient } from '../client';
import {
  Button,
  CardSkeleton,
  Chip,
  EmptyState,
  ErrorState,
  FAB,
  MenuSheet,
  useKeyboardOpen,
  usePull,
  type BarAction,
} from '../components';
import { t } from '../i18n';
import { pickFiles, type ChosenFile } from '../native';
import { CONTENT_WIDTH, space, usePalette } from '../theme';
import type { Route } from '../types';
import { ChoiceSheet, ErrorBanner, notifyError } from '../ui';
import { DOCUMENT_MAX_BYTES, type SharedSort } from './common/config';
import { categoryChoices, categoryLabel, sortChoices } from './labels';
import { PostCard } from './PostCard';
import { ShareForm } from './ShareForm';
import type { SharedCategory, SharedPage, SharedPost, SharedType } from './types';
import { usePostMenu } from './usePostActions';

type Filter = { type: SharedType | ''; category: SharedCategory | ''; sort: SharedSort };
type Listed = { items: SharedPost[]; pages: number; hasMore: boolean };
/** Where a list was left, so coming back from a post finds it unchanged. */
const views = new WeakMap<Route, { filter: Filter; offset: number }>();

/** Pages may overlap when something was added meanwhile. */
export const joinPages = (pages: SharedPost[][]): SharedPost[] => [
  ...new Map(pages.flat().map(post => [post.id, post])).values(),
];

function useSharedList(params: string) {
  const { api } = useClient();
  const path = `shared?${params}`;
  const [, render] = useState(0);
  const [failed, setFailed] = useState<{ path: string; message: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const turn = useRef(0);
  const run = useCallback(
    async (work: () => Promise<Listed>) => {
      const mine = ++turn.current;
      try {
        const listed = await work();
        if (mine !== turn.current) return;
        setCached(path, listed);
        setFailed(null);
        render(n => n + 1);
      } catch (problem) {
        if (mine === turn.current)
          setFailed({
            path,
            message: problem instanceof Error ? problem.message : t('Could not refresh.'),
          });
      }
    },
    [path],
  );
  /** Everything that was open, again. */
  const refresh = useCallback(
    () =>
      run(async () => {
        const count = getCached<Listed>(path)?.pages ?? 1;
        const pages = await Promise.all(
          Array.from({ length: count }, (_, index) => api<SharedPage>(`${path}&page=${index + 1}`)),
        );
        return {
          items: joinPages(pages.map(page => page.items)),
          pages: count,
          hasMore: pages[count - 1].hasMore,
        };
      }),
    [api, path, run],
  );
  const more = async () => {
    const current = getCached<Listed>(path);
    if (!current?.hasMore || adding) return;
    setAdding(true);
    await run(async () => {
      const next = await api<SharedPage>(`${path}&page=${current.pages + 1}`);
      return {
        items: joinPages([current.items, next.items]),
        pages: current.pages + 1,
        hasMore: next.hasMore,
      };
    });
    setAdding(false);
  };
  useEffect(() => {
    void refresh();
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter: its latest value counts
      turn.current++;
    };
  }, [refresh]);
  return {
    data: getCached<Listed>(path),
    error: failed?.path === path ? failed.message : '',
    refresh,
    more,
    adding,
  };
}

export function SharedScreen({
  route,
  query,
  navigate,
  onActions,
}: {
  route: Route;
  /** Typed in the app bar. */
  query: string;
  navigate: (route: Route) => void;
  onActions?: (actions: BarAction[]) => void;
}) {
  const c = usePalette();
  const { session } = useClient();
  const typing = useKeyboardOpen();
  const columns = useWindowDimensions().width >= 600 ? 2 : 1;
  const start = useRef(views.get(route)?.offset ?? 0);
  const [filter, setFilter] = useState<Filter>(
    () => views.get(route)?.filter ?? { type: '', category: '', sort: 'newest' },
  );
  const [search, setSearch] = useState(query.trim());
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const params = new URLSearchParams({ ...filter, search });
  for (const [name, value] of [...params]) if (!value) params.delete(name);
  const { data, error, refresh, more, adding } = useSharedList(params.toString());
  // The last results stay while the next ones load, so nothing flickers.
  const [last, setLast] = useState<Listed>();
  useEffect(() => {
    if (data) setLast(data);
  }, [data]);
  const shown = data ?? (error ? undefined : last);
  const pull = usePull(refresh);
  const change = (patch: Partial<Filter>) => {
    const next = { ...filter, ...patch };
    start.current = 0;
    views.set(route, { filter: next, offset: 0 });
    setFilter(next);
  };

  const [choosing, setChoosing] = useState<'category' | 'sort' | 'share' | null>(null);
  const [sharing, setSharing] = useState<{ files: ChosenFile[] | null } | null>(null);
  const deletedLabel = t('Recently deleted');
  // The shell makes a new `navigate` on every render; the button needs one.
  const go = useRef(navigate);
  go.current = navigate;
  useEffect(() => {
    onActions?.([
      {
        icon: 'trash',
        label: deletedLabel,
        testID: 'shared-deleted',
        onPress: () => go.current({ name: 'shared-deleted' }),
      },
    ]);
  }, [onActions, deletedLabel]);
  const chooseFiles = async () => {
    try {
      const files = await pickFiles(true, DOCUMENT_MAX_BYTES);
      if (files.length) setSharing({ files });
    } catch (problem) {
      notifyError(problem);
    }
  };

  const menuFor = usePostMenu({
    navigate,
    onChanged: () => void refresh(),
    onDeleted: () => void refresh(),
    onEdit: post => navigate({ name: 'shared-post', id: post.id, section: 'edit' }),
  });
  const mayShare = !!session?.permissions.includes('shared.post');
  const narrowed = !!(filter.type || filter.category || search);
  const wrap = { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm } as const;

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        key={columns}
        testID="shared-list"
        data={shown?.items ?? []}
        keyExtractor={post => post.id}
        numColumns={columns}
        columnWrapperStyle={columns > 1 ? { gap: space.lg } : undefined}
        // Enough rows for the place the list was left at to exist again.
        initialNumToRender={start.current ? shown?.items.length : 4}
        contentOffset={{ x: 0, y: start.current }}
        onScroll={event =>
          views.set(route, { filter, offset: event.nativeEvent.contentOffset.y })
        }
        scrollEventThrottle={100}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl {...pull} colors={[c.primary]} progressBackgroundColor={c.surface} />
        }
        contentContainerStyle={{
          width: '100%',
          maxWidth: CONTENT_WIDTH,
          alignSelf: 'center',
          paddingHorizontal: space.lg,
          paddingBottom: 96, // clear of the FAB
          gap: space.lg,
        }}
        ListHeaderComponent={
          <View style={{ gap: space.xs }}>
            <View accessibilityLabel={t('Filter by type')} style={wrap}>
              {(
                [
                  ['', t('All')],
                  ['DOCUMENT', t('Documents')],
                  ['CODE', t('Code')],
                  ['LINK', t('Links')],
                ] as const
              ).map(([type, label]) => (
                <Chip
                  key={type}
                  label={label}
                  selected={filter.type === type}
                  testID={`shared-type-${type || 'all'}`}
                  onPress={() => change({ type })}
                />
              ))}
            </View>
            <View style={wrap}>
              <Chip
                label={filter.category ? categoryLabel(filter.category) : t('All categories')}
                accessibilityLabel={`${t('Category')}, ${
                  filter.category ? categoryLabel(filter.category) : t('All categories')
                }`}
                selected={!!filter.category}
                testID="shared-category"
                onPress={() => setChoosing('category')}
              />
              <Chip
                label={sortChoices().find(choice => choice.value === filter.sort)!.label}
                accessibilityLabel={`${t('Sort by')}, ${
                  sortChoices().find(choice => choice.value === filter.sort)!.label
                }`}
                selected={filter.sort !== 'newest'}
                testID="shared-sort"
                onPress={() => setChoosing('sort')}
              />
            </View>
            {error && data ? <ErrorBanner message={error} retry={() => void refresh()} /> : null}
          </View>
        }
        ListEmptyComponent={
          error ? (
            <ErrorState message={error} onRetry={() => void refresh()} />
          ) : !shown ? (
            <CardSkeleton cards={3} />
          ) : narrowed ? (
            <EmptyState
              icon="search"
              title={t('Nothing found')}
              body={t('Try another search or remove a filter.')}
            />
          ) : (
            <EmptyState
              icon="shared"
              title={mayShare ? t('Share the first document or link') : t('Nothing here')}
              body={t('Recipes, school papers, useful pages: keep them where everyone can find them.')}
            />
          )
        }
        ListFooterComponent={
          shown?.hasMore ? (
            <Button
              variant="tonal"
              testID="shared-show-more"
              disabled={adding}
              onPress={() => void more()}
            >
              {adding ? t('Loading…') : t('Show more')}
            </Button>
          ) : undefined
        }
        renderItem={({ item }) => (
          <View style={{ flex: 1 / columns }}>
            <PostCard
              post={item}
              menu={menuFor(item)}
              onOpen={() => navigate({ name: 'shared-post', id: item.id })}
            />
          </View>
        )}
      />
      {mayShare && !typing ? (
        <FAB label={t('Share')} testID="shared-share" onPress={() => setChoosing('share')} />
      ) : null}
      {choosing === 'share' ? (
        <MenuSheet
          title={t('Share')}
          onClose={() => setChoosing(null)}
          items={[
            {
              label: t('Upload file'),
              icon: 'file',
              testID: 'share-file',
              onPress: () => void chooseFiles(),
            },
            {
              label: t('Add link'),
              icon: 'link',
              testID: 'share-link',
              onPress: () => setSharing({ files: null }),
            },
          ]}
        />
      ) : null}
      {choosing === 'category' ? (
        <ChoiceSheet
          title={t('Category')}
          value={filter.category}
          options={[{ value: '', label: t('All categories') }, ...categoryChoices()]}
          onClose={() => setChoosing(null)}
          onChange={value => change({ category: value as Filter['category'] })}
        />
      ) : null}
      {choosing === 'sort' ? (
        <ChoiceSheet
          title={t('Sort by')}
          value={filter.sort}
          options={sortChoices()}
          onClose={() => setChoosing(null)}
          onChange={value => change({ sort: value as SharedSort })}
        />
      ) : null}
      {sharing ? (
        <ShareForm
          files={sharing.files}
          onShared={() => void refresh()}
          onClose={() => setSharing(null)}
        />
      ) : null}
    </View>
  );
}
