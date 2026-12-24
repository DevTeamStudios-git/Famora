import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Linking,
  RefreshControl,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  useAction,
  useClient,
  useResource,
  setCached,
  getCached,
} from './client';
import {
  Chip,
  EmptyState,
  ErrorState,
  FAB,
  ImageViewer,
  OverflowMenu,
  SectionHeader,
  Skeleton,
  useKeyboardOpen,
  usePull,
  useSnackbar,
  type MenuItem,
} from './components';
import { toolIcons } from './icons';
import { CONTENT_WIDTH, radius, space, usePalette } from './theme';
import { ItemRow, MemoryTile } from './tools/ItemRow';
import { ItemSheet, memoryFacts, OnlyYou } from './tools/ItemSheet';
import { PollCard } from './tools/PollCard';
import {
  CLOSED,
  editableFields,
  filtersFor,
  groupsFor,
  matches,
  pollClosed,
  valuesToSend,
} from './tools/facts';
import {
  Button,
  Card,
  Empty,
  ErrorBanner,
  FormModal,
  Label,
  Busy,
  Sheet,
  confirmDelete,
  notifyError,
} from './ui';
import { optimisticItem, toMultipart } from './model';
import { download } from './native';
import type { PickedFile, Values, Workspace, WorkspaceItem } from './types';

import { getLocale, t } from './i18n';

type Entry =
  | { key: string; title: string; opens: boolean }
  | { key: string; item: WorkspaceItem; first: boolean; last: boolean };

export function WorkspaceScreen({
  kind,
  query = '',
  open,
}: {
  kind: string;
  query?: string;
  /** The item a notification led to. */
  open?: string;
}) {
  const path = `workspace/${kind}`;
  const { api, session } = useClient();
  const action = useAction();
  const notify = useSnackbar();
  const { data, error, refresh } = useResource<Workspace>(path);
  const pull = usePull(refresh);
  const typing = useKeyboardOpen();
  const { width: windowWidth } = useWindowDimensions();
  const [chosen, setFilter] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(
    // A poll shows everything in the list itself.
    kind === 'polls' ? null : open ?? null,
  );
  // The list may still be an old one that does not have it yet.
  const awaited = useRef(open);
  const [editor, setEditor] = useState<WorkspaceItem | 'new' | null>(null);
  const [draft, setDraft] = useState<{
    values: Values;
    files: Record<string, PickedFile>;
  } | null>(null);
  const [mutating, setMutating] = useState(false);
  const [history, setHistory] = useState<WorkspaceItem | null>(null);
  /** Tasks being ticked. Each is saved alone, so several can run at once. */
  const ticking = useRef(new Set<string>());
  const renewed = useRef(0);
  const c = usePalette();
  const now = new Date();
  const config = data?.config || session?.modules[kind];
  const may = (permission: string) => !!session?.permissions.includes(permission);
  const canAssign = may('tasks.assign');
  const canCreate = data?.canCreate ?? !!(config && may(config.create));
  const members = data?.members ?? [];
  const all = data?.items ?? [];
  const filters = filtersFor(kind, all, now);
  // A category that no longer exists must not hide everything.
  const filter = filters.some(option => option.value === chosen) ? chosen : null;
  const items = all.filter(item => matches(kind, item, filter, query, now));
  const opened = all.find(item => item.id === openId);

  // A deleted or removed item closes its own sheet for good.
  useEffect(() => {
    if (!openId || !data) return;
    if (data.items.some(item => item.id === openId)) awaited.current = undefined;
    else if (openId !== awaited.current) setOpenId(null);
  }, [openId, data]);

  const editable = (item: WorkspaceItem) =>
    !!data?.canEdit && item.canEdit !== false && !item.pending;
  const deletable = (item: WorkspaceItem) =>
    !!data?.canDelete && item.canDelete !== false && !item.pending;
  /** Changes one item on screen and leaves the others as they are by then. */
  const patch = (id: string, change: (item: WorkspaceItem) => WorkspaceItem) => {
    const current = getCached<Workspace>(path);
    if (current)
      setCached(path, {
        ...current,
        items: current.items.map(item => (item.id === id ? change(item) : item)),
      });
  };
  /** The item as the server has it now: its values and its links go stale. */
  const latest = async (id: string) => {
    const fresh = (await api<Workspace>(path)).items.find(item => item.id === id);
    if (!fresh) throw new Error(t('This item is no longer available.'));
    return fresh;
  };

  const save = async (values: Values, files: Record<string, PickedFile>) => {
    setMutating(true);
    setDraft({ values: { ...values }, files: { ...files } });
    const previous = getCached<Workspace>(path);
    const editing = editor && editor !== 'new' ? editor : null;
    const id = editing?.id || `pending-${Date.now()}`;
    if (previous) {
      const next = optimisticItem(values, id, editing || undefined);
      setCached(path, {
        ...previous,
        items: editing
          ? previous.items.map(item => (item.id === id ? next : item))
          : [next, ...previous.items],
      });
    }
    setEditor(null);
    try {
      await api(`${path}${editing ? `/${editing.id}` : ''}`, {
        method: 'POST',
        body: toMultipart(valuesToSend(kind, values, canAssign), files),
      });
      await refresh();
      setDraft(null);
      notify({ message: t('Saved.') });
    } catch (problem) {
      if (previous) setCached(path, previous);
      setEditor(editing || 'new');
      notifyError(problem);
    } finally {
      setMutating(false);
    }
  };
  const remove = async (item: WorkspaceItem) => {
    setMutating(true);
    const previous = getCached<Workspace>(path);
    if (previous)
      setCached(path, {
        ...previous,
        items:
          kind === 'polls'
            ? previous.items.map(row => (row.id === item.id ? { ...row, body: CLOSED } : row))
            : previous.items.filter(row => row.id !== item.id),
      });
    try {
      await api(`${path}/${item.id}`, { method: 'DELETE' });
      await refresh();
      notify({ message: kind === 'polls' ? t('Poll closed.') : t('Deleted.') });
    } catch (problem) {
      if (previous) setCached(path, previous);
      throw problem;
    } finally {
      setMutating(false);
    }
  };
  const vote = async (item: WorkspaceItem, optionId: string) => {
    setMutating(true);
    const previous = getCached<Workspace>(path);
    patch(item.id, row => ({
      ...row,
      options: row.options?.map(option => {
        const mine =
          option.id === optionId
            ? !option.mine
            : row.values.isMultipleChoice
            ? option.mine
            : false;
        return {
          ...option,
          mine,
          votes: Math.max(0, option.votes + Number(mine) - Number(option.mine)),
        };
      }),
    }));
    try {
      await action('vote', item.id, optionId);
      await refresh();
    } catch (problem) {
      if (previous) setCached(path, previous);
      notifyError(problem);
    } finally {
      setMutating(false);
    }
  };
  /** The server replaces the whole task, so everything else is sent back too. */
  const setStatus = async (item: WorkspaceItem, status: string, undo = false) => {
    if (ticking.current.has(item.id)) return;
    ticking.current.add(item.id);
    const before = item.values.status;
    const show = (value: Values[string]) =>
      patch(item.id, row => ({ ...row, values: { ...row.values, status: value } }));
    show(status);
    try {
      const fresh = await latest(item.id);
      await api(`${path}/${item.id}`, {
        method: 'POST',
        body: toMultipart(valuesToSend(kind, { ...fresh.values, status }, canAssign)),
      });
      if (!undo)
        notify({
          message: status === 'COMPLETED' ? t('Task completed.') : t('Task reopened.'),
          action: {
            label: t('Undo'),
            onPress: () => {
              const values = { ...fresh.values, status };
              void setStatus({ ...fresh, values }, String(before ?? 'TODO'), true);
            },
          },
        });
    } catch (problem) {
      show(before);
      notifyError(problem);
    } finally {
      ticking.current.delete(item.id);
      // An answer from the middle of another tick would briefly undo it.
      if (!ticking.current.size) void refresh();
    }
  };
  const toggle = (item: WorkspaceItem) =>
    void setStatus(item, item.values.status === 'COMPLETED' ? 'TODO' : 'COMPLETED');
  const visit = (url: string) => void Linking.openURL(url).catch(notifyError);
  /** Links to files last five minutes, so each use asks for a new one. */
  const fetchFile = (item: WorkspaceItem) =>
    void latest(item.id)
      .then(async fresh => {
        if (!fresh.url) throw new Error(t('This item is no longer available.'));
        if (fresh.mediaType?.startsWith('video/')) await Linking.openURL(fresh.url);
        else await download(fresh.url, fresh.title);
      })
      .catch(notifyError);
  const renewLinks = () => {
    // Once a minute at most: a picture that is really gone fails every time.
    if (Date.now() - renewed.current < 60000) return;
    renewed.current = Date.now();
    void refresh();
  };

  const edit = (item: WorkspaceItem) => {
    setOpenId(null);
    setDraft(null);
    setEditor(item);
  };
  const menuFor = (item: WorkspaceItem): MenuItem[] => [
    ...(['personal', 'notebook'].includes(kind) && !item.pending
      ? [
          {
            label: t('Version history'),
            icon: 'clock' as const,
            onPress: () => {
              setOpenId(null);
              setHistory(item);
            },
          },
        ]
      : []),
    ...(kind === 'polls'
      ? deletable(item) && !pollClosed(item, now)
        ? [
            {
              label: t('Close poll'),
              icon: 'lock' as const,
              disabled: mutating,
              onPress: () =>
                Alert.alert(
                  t('Close this poll?'),
                  t('Nobody can vote after this. The results stay visible.'),
                  [
                    { text: t('Cancel'), style: 'cancel' },
                    {
                      text: t('Close poll'),
                      onPress: () => void remove(item).catch(notifyError),
                    },
                  ],
                ),
            },
          ]
        : []
      : deletable(item)
      ? [
          {
            label: t('Delete'),
            icon: 'trash' as const,
            danger: true,
            disabled: mutating,
            testID: 'item-delete',
            onPress: () => confirmDelete(item.title, () => remove(item)),
          },
        ]
      : []),
  ];

  const memories = kind === 'memories';
  const column = Math.min(windowWidth, CONTENT_WIDTH) - space.lg * 2;
  const columns = !memories ? 1 : column >= 560 ? 3 : 2;
  const tile = (column - space.md * (columns - 1)) / columns;
  const groups = groupsFor(kind, items).filter(group => group.items.length);
  const entries: Entry[] = groups.flatMap((group, index) => [
    // The first heading only helps when a second group follows.
    ...(group.title && (index || groups.length > 1)
      ? [{ key: `title-${group.title}`, title: group.title, opens: !index }]
      : []),
    ...group.items.map((item, at) => ({
      key: item.id,
      item,
      first: at === 0,
      last: at === group.items.length - 1,
    })),
  ]);
  const add = memories || kind === 'files' ? t('Upload') : t('Add');
  const create = () => {
    setDraft(null);
    setEditor('new');
  };
  const narrowed = !!query.trim() || filter !== null;

  const renderEntry = ({ item: entry }: { item: Entry }) => {
    if (!('item' in entry))
      return (
        <View style={{ paddingTop: entry.opens ? 0 : space.lg, paddingBottom: space.sm }}>
          <SectionHeader title={entry.title} />
        </View>
      );
    const { item, first, last } = entry;
    if (memories)
      return (
        <MemoryTile
          item={item}
          width={tile}
          onOpen={() => setOpenId(item.id)}
          onBroken={renewLinks}
        />
      );
    if (kind === 'polls')
      return (
        <View style={{ paddingBottom: space.md }}>
          <PollCard
            item={item}
            menu={menuFor(item)}
            canVote={may('polls.vote')}
            busy={mutating}
            onVote={optionId => void vote(item, optionId)}
          />
        </View>
      );
    return (
      // One surface per group, drawn row by row so a long list stays quick.
      <View
        style={{
          backgroundColor: c.surface,
          borderColor: c.line,
          borderLeftWidth: 1,
          borderRightWidth: 1,
          borderTopWidth: first ? 1 : 0,
          borderBottomWidth: last ? 1 : 0,
          borderTopLeftRadius: first ? radius.card : 0,
          borderTopRightRadius: first ? radius.card : 0,
          borderBottomLeftRadius: last ? radius.card : 0,
          borderBottomRightRadius: last ? radius.card : 0,
          overflow: 'hidden',
        }}
      >
        {first ? null : (
          <View style={{ height: 1, marginLeft: space.lg, backgroundColor: c.line }} />
        )}
        <ItemRow
          kind={kind}
          item={item}
          members={members}
          onOpen={() => setOpenId(item.id)}
          onToggle={editable(item) ? () => toggle(item) : undefined}
          onVisit={visit}
          onDownload={() => fetchFile(item)}
        />
      </View>
    );
  };

  if (error && !data)
    return (
      <ErrorState
        message={error}
        onRetry={() => {
          void refresh();
        }}
      />
    );
  return (
    <>
      <FlatList
        key={columns}
        data={entries}
        numColumns={columns}
        columnWrapperStyle={columns > 1 ? { gap: space.md } : undefined}
        keyExtractor={entry => entry.key}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          width: '100%',
          maxWidth: CONTENT_WIDTH,
          alignSelf: 'center',
          paddingHorizontal: space.lg,
          paddingTop: space.sm,
          // Leaves the last row clear of the button.
          paddingBottom: canCreate ? 96 : space.xxl,
        }}
        refreshControl={
          <RefreshControl {...pull} colors={[c.primary]} progressBackgroundColor={c.surface} />
        }
        ListHeaderComponent={
          <View style={{ gap: space.md, paddingBottom: space.md }}>
            {kind === 'personal' ? <OnlyYou /> : null}
            {filters.length ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                // To the edges, so a cut-off chip shows there is more.
                style={{ marginHorizontal: -space.lg }}
                contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.lg }}
              >
                <Chip
                  label={t('All')}
                  testID="filter-all"
                  selected={filter === null}
                  onPress={() => setFilter(null)}
                />
                {filters.map(option => (
                  <Chip
                    key={option.value}
                    label={option.label}
                    testID={`filter-${option.value}`}
                    selected={filter === option.value}
                    onPress={() => setFilter(option.value)}
                  />
                ))}
              </ScrollView>
            ) : null}
            <ErrorBanner
              message={error}
              retry={() => {
                void refresh();
              }}
            />
          </View>
        }
        ListEmptyComponent={
          !data ? (
            memories ? (
              <View
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={t('Loading…')}
                style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}
              >
                {Array.from({ length: columns * 2 }, (_, index) => (
                  <View
                    key={index}
                    style={{
                      width: tile,
                      height: tile,
                      borderRadius: radius.card,
                      backgroundColor: c.subtle,
                    }}
                  />
                ))}
              </View>
            ) : (
              <Skeleton rows={5} />
            )
          ) : narrowed ? (
            <EmptyState
              icon="search"
              title={t('No matching items')}
              body={query.trim() ? t('Try another search.') : t('Try another filter.')}
            />
          ) : (
            <EmptyState
              icon={toolIcons[kind]}
              body={
                canCreate
                  ? t('Add the first item to get started.')
                  : t('What your family adds will appear here.')
              }
            />
          )
        }
        renderItem={renderEntry}
      />
      {canCreate && !typing ? (
        <FAB testID="workspace-add" label={add} disabled={mutating} onPress={create} />
      ) : null}
      {opened && memories && opened.url && !opened.mediaType?.startsWith('video/') ? (
        <ImageViewer
          uri={opened.url}
          name={opened.title}
          detail={memoryFacts(opened) || undefined}
          onClose={() => setOpenId(null)}
          onDownload={() => fetchFile(opened)}
          onError={renewLinks}
        >
          <OverflowMenu
            title={opened.title}
            testID="item-more"
            items={[
              ...(editable(opened)
                ? [
                    {
                      label: t('Edit'),
                      icon: 'pencil' as const,
                      testID: 'item-edit',
                      onPress: () => edit(opened),
                    },
                  ]
                : []),
              ...menuFor(opened),
            ]}
          />
        </ImageViewer>
      ) : opened ? (
        <ItemSheet
          kind={kind}
          item={opened}
          members={members}
          menu={menuFor(opened)}
          onClose={() => setOpenId(null)}
          onEdit={editable(opened) && !mutating ? () => edit(opened) : undefined}
          onToggle={
            editable(opened)
              ? () => {
                  setOpenId(null);
                  toggle(opened);
                }
              : undefined
          }
          onVisit={visit}
          onDownload={() => fetchFile(opened)}
        />
      ) : null}
      {editor && config ? (
        <FormModal
          key={editor === 'new' ? 'new' : editor.id}
          title={
            editor === 'new'
              ? t('New item in {title}', { title: config.title })
              : t('Edit item')
          }
          fields={editableFields(kind, config.fields, {
            editing: editor !== 'new',
            canAssign,
          })}
          values={draft?.values ?? (editor === 'new' ? {} : editor.values)}
          initialFiles={draft?.files}
          members={members}
          editing={editor !== 'new'}
          unsaved={!!draft}
          onClose={() => setEditor(null)}
          onSave={save}
        />
      ) : null}
      {history ? (
        <HistoryModal
          item={history}
          personal={kind === 'personal'}
          canEdit={data?.canEdit || false}
          onClose={() => setHistory(null)}
          onRestore={() => {
            setHistory(null);
            void refresh();
          }}
        />
      ) : null}
    </>
  );
}
function HistoryModal({
  item,
  personal,
  canEdit,
  onClose,
  onRestore,
}: {
  item: WorkspaceItem;
  personal: boolean;
  canEdit: boolean;
  onClose: () => void;
  onRestore: () => void;
}) {
  const { data, error, loading } = useResource<
    { id: string; body: string; createdAt: string }[]
  >(`history/${item.id}/${personal ? 'personal' : 'family'}`);
  const action = useAction();
  return (
    <Sheet title={t('Note history')} onClose={onClose}>
      <ErrorBanner message={error} />
      {loading && !data ? <Busy /> : null}
      {!data?.length && !loading ? (
        <Empty
          title={t('No saved versions yet')}
          body={t('Earlier note versions appear after you edit this note.')}
        />
      ) : null}
      {data?.map(version => (
        <Card key={version.id}>
          <Label muted>{new Date(version.createdAt).toLocaleString(getLocale())}</Label>
          <Label>{version.body}</Label>
          {canEdit ? (
            <Button
              secondary
              onPress={() =>
                Alert.alert(
                  t('Restore this version?'),
                  t('The current note will be saved in version history.'),
                  [
                    { text: t('Cancel'), style: 'cancel' },
                    {
                      text: t('Restore'),
                      onPress: () => {
                        void action('note-restore', item.id, version.id, {
                          personal,
                        })
                          .then(onRestore)
                          .catch(notifyError);
                      },
                    },
                  ],
                )
              }
            >
              {t('Restore version')}
            </Button>
          ) : null}
        </Card>
      ))}
    </Sheet>
  );
}
