import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  AppText,
  Avatar,
  BottomSheet,
  Chip,
  EmptyState,
  FAB,
  IconButton,
  ListGroup,
  ListRow,
  Page,
  SearchField,
  Skeleton,
  type BarAction,
} from './components';
import {
  useAction,
  useClient,
  useResource,
  setCached,
  getCached,
} from './client';
import { Composer } from './conversation/Composer';
import { MessageList } from './conversation/MessageList';
import { getLocale, t } from './i18n';
import { Icon, type IconName } from './icons';
import { pickFile } from './native';
import { CONTENT_WIDTH, radius, space, TARGET, usePalette } from './theme';
import type { ChatMessage, DMData, PickedFile, Route } from './types';
import { confirmDelete, ErrorBanner, FormModal, notifyError } from './ui';

type ChatData = {
  conversationId: string;
  messages: ChatMessage[];
  pinnedMessages?: ChatMessage[];
  savedMessages?: ChatMessage[];
};
type Filter = 'all' | 'pinned' | 'saved';
const EMOJI = ['👍', '❤️', '😂', '🎉', '😮', '🙏'];
const NO_MESSAGES: ChatMessage[] = [];
export function ChatScreen({
  onActions,
}: {
  /** Puts this screen's own buttons in the app bar. */
  onActions?: (actions: BarAction[]) => void;
}) {
  const { data, error, refresh } = useResource<ChatData>(
    'chat',
    10000,
  );
  const { session, api, supabase } = useClient();
  const action = useAction();
  const ink = usePalette();
  const [body, setBody] = useState('');
  const [reply, setReply] = useState<ChatMessage | null>(null);
  const [selected, setSelected] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [attachments, setAttachments] = useState<PickedFile[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [choosing, setChoosing] = useState(false);
  const [connection, setConnection] = useState<
    'connecting' | 'live' | 'reconnecting'
  >('connecting');
  const [typing, setTyping] = useState<
    Record<string, { name: string; until: number }>
  >({});
  const channelRef = useRef<ReturnType<
    NonNullable<typeof supabase>['channel']
  > | null>(null);
  const can = (key: string) => session?.permissions.includes(key) || false;
  const filterLabel = t('Filter messages');
  useEffect(() => {
    onActions?.([
      {
        icon: 'filter',
        label: filterLabel,
        testID: 'chat-filter',
        onPress: () => setChoosing(true),
      },
    ]);
  }, [onActions, filterLabel]);
  useEffect(() => {
    if (!supabase || !session || !data?.conversationId) return;
    let subscribed = true;
    const channel = supabase
      .channel(`family:${session.family.id}:chat`, {
        config: { private: true },
      })
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `conversationId=eq.${data.conversationId}`,
        },
        () => {
          void refresh();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'message_reactions' },
        () => {
          void refresh();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pinned_messages' },
        () => {
          void refresh();
        },
      )
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if (payload.memberId !== session.memberId)
          setTyping(current => ({
            ...current,
            [payload.memberId]: {
              name: payload.displayName,
              until: payload.isTyping ? Date.now() + 5000 : 0,
            },
          }));
      })
      .subscribe(status => {
        // Closing this channel on the way out also reports a status.
        if (!subscribed) return;
        setConnection(status === 'SUBSCRIBED' ? 'live' : 'reconnecting');
        if (status === 'SUBSCRIBED') void refresh();
      });
    channelRef.current = channel;
    return () => {
      subscribed = false;
      setConnection('connecting');
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
    // Only who and where matter: a refreshed session must not reconnect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    supabase,
    session?.family.id,
    session?.memberId,
    data?.conversationId,
    refresh,
  ]);
  useEffect(() => {
    const interval = setInterval(
      () =>
        setTyping(current =>
          Object.fromEntries(
            Object.entries(current).filter(
              ([, entry]) => entry.until > Date.now(),
            ),
          ),
        ),
      3000,
    );
    return () => clearInterval(interval);
  }, []);
  const type = (value: string) => {
    setBody(value);
    if (
      session?.preferences.privacy?.showPresence !== false &&
      data?.conversationId
    )
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'typing',
        payload: {
          conversationId: data.conversationId,
          memberId: session?.memberId,
          displayName: session?.user.displayName,
          isTyping: !!value,
        },
      });
  };
  /** Says whether the message went through. */
  const send = async (attachment?: PickedFile, voice = false): Promise<boolean> => {
    if ((!body.trim() && !attachment && !attachments.length) || !data || busy)
      return false;
    const text = body.trim(),
      previous = getCached<ChatData>('chat');
    const pendingId = `pending-${Date.now()}`;
    const pending: ChatMessage = {
      id: pendingId,
      body:
        text ||
        attachment?.name ||
        attachments.map(file => file.name).join(', '),
      createdAt: new Date().toISOString(),
      sender: {
        memberId: session!.memberId,
        displayName: session!.user.displayName,
      },
      isMine: true,
      reactions: [],
      attachments: [],
      replyTo: reply
        ? { id: reply.id, body: reply.body, sender: reply.sender }
        : undefined,
      pending: true,
      isPinned: false,
      isSavedByMe: false,
    };
    setFilter('all');
    if (previous)
      setCached('chat', {
        ...previous,
        messages: [...previous.messages, pending],
      });
    setBody('');
    const queuedFiles = attachment ? [attachment] : attachments;
    setAttachments([]);
    setReply(null);
    setBusy(true);
    try {
      const uploaded = await Promise.all(
        queuedFiles.map(async file => {
          if (file.size && file.size > 4 * 1024 * 1024)
            throw new Error(t('Choose a chat file smaller than 4 MB.'));
          const form = new FormData();
          form.append('file', {
            uri: file.uri,
            name: file.name,
            type: file.type,
          } as unknown as Blob);
          form.append('voice', String(voice));
          return api<{ path: string; fileName: string }>('chat-upload', {
            method: 'POST',
            body: form,
          });
        }),
      );
      await action('chat-send', undefined, undefined, {
        body: text,
        replyToId: reply?.id || null,
        ...(uploaded.length
          ? voice
            ? {
                voice: {
                  ...uploaded[0],
                  durationMs: attachment?.durationMs || 1000,
                },
              }
            : { attachments: uploaded }
          : {}),
      });
      await refresh();
      return true;
    } catch (problem) {
      if (previous) setCached('chat', previous);
      setBody(text);
      setReply(reply);
      if (!voice) setAttachments(queuedFiles);
      notifyError(problem);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const messageAction = useCallback(
    async (kind: string, message: ChatMessage, value?: string) => {
      setSelected(null);
      try {
        await action(`chat-${kind}`, message.id, value);
        await refresh();
      } catch (problem) {
        notifyError(problem);
      }
    },
    [action, refresh],
  );
  const react = useCallback(
    (message: ChatMessage, emoji: string) => {
      void messageAction('react', message, emoji);
    },
    [messageAction],
  );
  const attach = async () => {
    try {
      const file = await pickFile();
      if (!file) return;
      if (file.size > 4 * 1024 * 1024)
        throw new Error(t('Choose a chat file smaller than 4 MB.'));
      setAttachments(current => [...current, file]);
    } catch (problem) {
      notifyError(problem);
    }
  };
  const messages = useMemo(() => {
    if (filter === 'all') return data?.messages ?? NO_MESSAGES;
    const listed =
      (filter === 'pinned' ? data?.pinnedMessages : data?.savedMessages) ??
      data?.messages ??
      NO_MESSAGES;
    return listed.filter(message =>
      filter === 'pinned' ? message.isPinned : message.isSavedByMe,
    );
  }, [data, filter]);
  const options = (message: ChatMessage) => {
    const entries: (
      | { title: string; icon: IconName; danger?: boolean; onPress: () => void }
      | false
    )[] = [
      can('chat.send') && {
        title: t('Reply'),
        icon: 'reply',
        onPress: () => {
          setReply(message);
          setSelected(null);
        },
      },
      {
        title: message.isSavedByMe ? t('Unsave') : t('Save message'),
        icon: 'bookmark',
        onPress: () => {
          void messageAction('save', message);
        },
      },
      can('chat.pin_any_message') && {
        title: message.isPinned ? t('Unpin') : t('Pin message'),
        icon: 'pin',
        onPress: () => {
          void messageAction('pin', message);
        },
      },
      message.isMine &&
        can('chat.edit_own') && {
          title: t('Edit message'),
          icon: 'pencil',
          onPress: () => {
            setEditing(message);
            setSelected(null);
          },
        },
      ((message.isMine && can('chat.edit_own')) || can('chat.delete_any_message')) && {
        title: t('Delete message'),
        icon: 'trash',
        danger: true,
        onPress: () =>
          confirmDelete(
            t('Message'),
            () => messageAction('delete', message),
            t('Delete this message?'),
          ),
      },
    ];
    return entries.filter(entry => entry !== false);
  };
  const filters: { value: Filter; label: string; icon: IconName }[] = [
    { value: 'all', label: t('All messages'), icon: 'chat' },
    { value: 'pinned', label: t('Pinned'), icon: 'pin' },
    { value: 'saved', label: t('Saved'), icon: 'bookmark' },
  ];
  const writers = Object.values(typing)
    .map(entry => entry.name)
    .join(', ');
  return (
    <View style={{ flex: 1 }}>
      <Banner error={error} retry={refresh} />
      {filter !== 'all' ? (
        <View style={{ flexDirection: 'row', paddingHorizontal: space.lg }}>
          <Chip
            removable
            label={filters.find(entry => entry.value === filter)!.label}
            testID="chat-filter-chip"
            onPress={() => setFilter('all')}
          />
        </View>
      ) : null}
      {connection === 'reconnecting' ? (
        <Status>{t('Reconnecting…')}</Status>
      ) : null}
      <MessageList
        messages={messages}
        live={filter === 'all'}
        loading={!data && !error}
        onRefresh={refresh}
        emptyTitle={
          filter === 'all'
            ? t('Start the conversation')
            : filter === 'pinned'
            ? t('No pinned messages')
            : t('No saved messages')
        }
        emptyBody={
          filter === 'all'
            ? t('Your family’s messages will appear here.')
            : t('Hold a message to see what you can do with it.')
        }
        onOptions={setSelected}
        onReact={can('chat.react') ? react : undefined}
      />
      {writers ? <Status>{`${writers} ${t('typing…')}`}</Status> : null}
      {can('chat.send') ? (
        <Composer
          placeholder={t('Message your family')}
          value={body}
          onChangeText={type}
          busy={busy}
          ready={Boolean(body.trim() || attachments.length)}
          onSend={() => {
            void send();
          }}
          onAttach={() => {
            void attach();
          }}
          attachDisabled={attachments.length >= 10}
          onVoice={clip => send(clip, true)}
        >
          {reply ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Icon name="reply" color={ink.muted} />
              <AppText role="secondary" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                {t('Replying to')} {reply.sender?.displayName}: {reply.body}
              </AppText>
              <IconButton
                icon="close"
                label={t('Cancel reply')}
                onPress={() => setReply(null)}
              />
            </View>
          ) : null}
          {attachments.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {attachments.map((file, index) => (
                <Chip
                  key={`${file.uri}-${index}`}
                  removable
                  label={file.name}
                  accessibilityLabel={t('Remove {name}', { name: file.name })}
                  onPress={() =>
                    setAttachments(current => current.filter((_, at) => at !== index))
                  }
                />
              ))}
            </View>
          ) : null}
        </Composer>
      ) : null}
      {choosing ? (
        <BottomSheet
          title={t('Filter messages')}
          closeLabel={t('Close')}
          onClose={() => setChoosing(false)}
        >
          <SheetRows>
            {filters.map(entry => (
              <ListRow
                key={entry.value}
                title={entry.label}
                leading={<Icon name={entry.icon} color={ink.muted} />}
                selected={filter === entry.value}
                testID={`chat-filter-${entry.value}`}
                onPress={() => {
                  setFilter(entry.value);
                  setChoosing(false);
                }}
              />
            ))}
          </SheetRows>
        </BottomSheet>
      ) : null}
      {selected ? (
        <BottomSheet
          title={t('Message options')}
          closeLabel={t('Close')}
          onClose={() => setSelected(null)}
        >
          {selected.body ? (
            <AppText role="secondary" tone="muted" numberOfLines={2}>
              {selected.body}
            </AppText>
          ) : null}
          {can('chat.react') ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
              {EMOJI.map(emoji => {
                const chosen = selected.reactions.some(
                  reaction => reaction.emoji === emoji && reaction.reactedByMe,
                );
                return (
                  <Pressable
                    key={emoji}
                    accessibilityRole="button"
                    accessibilityLabel={t('React with {emoji}', { emoji })}
                    accessibilityState={{ selected: chosen }}
                    onPress={() => react(selected, emoji)}
                    style={({ pressed }) => ({
                      width: TARGET,
                      height: TARGET,
                      borderRadius: radius.full,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: chosen || pressed ? ink.tint : ink.subtle,
                      borderWidth: 1,
                      borderColor: chosen ? ink.primary : 'transparent',
                    })}
                  >
                    <AppText role="title" allowFontScaling={false}>
                      {emoji}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <SheetRows>
            {options(selected).map(option => (
              <ListRow
                key={option.title}
                title={option.title}
                danger={option.danger}
                // An action, not a link to a page.
                trailing={null}
                leading={
                  <Icon name={option.icon} color={option.danger ? ink.danger : ink.muted} />
                }
                onPress={option.onPress}
              />
            ))}
          </SheetRows>
        </BottomSheet>
      ) : null}
      {editing ? (
        <FormModal
          title={t('Edit message')}
          fields={[
            {
              name: 'body',
              label: t('Message'),
              type: 'textarea',
              required: true,
            },
          ]}
          values={{ body: editing.body }}
          onClose={() => setEditing(null)}
          onSave={async values => {
            await action('chat-edit', editing.id, String(values.body));
            setEditing(null);
            await refresh();
          }}
        />
      ) : null}
    </View>
  );
}

/** Rows that reach the edges of a sheet. */
function SheetRows({ children }: { children: React.ReactNode }) {
  return <View style={{ marginHorizontal: -space.lg }}>{children}</View>;
}
function Banner({ error, retry }: { error: string; retry: () => Promise<void> }) {
  if (!error) return null;
  return (
    <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
      <ErrorBanner
        message={error}
        retry={() => {
          void retry();
        }}
      />
    </View>
  );
}
/** A quiet line about the conversation itself. */
function Status({ children }: { children: string }) {
  return (
    <AppText
      role="caption"
      tone="muted"
      accessibilityLiveRegion="polite"
      style={{
        width: '100%',
        maxWidth: CONTENT_WIDTH,
        alignSelf: 'center',
        paddingHorizontal: space.lg,
        paddingVertical: space.xs,
      }}
    >
      {children}
    </AppText>
  );
}

export function DMScreen({
  id,
  navigate,
  onTitle,
}: {
  id?: string;
  navigate: (route: Route) => void;
  /** Names the app bar after the other people in the conversation. */
  onTitle: (title: string) => void;
}) {
  const path = id ? `dms/${id}` : 'dms';
  const { data, error, refresh } = useResource<DMData>(
    path,
    id ? 8000 : 0,
  );
  const { session, supabase } = useClient();
  const action = useAction();
  const [body, setBody] = useState('');
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const me = session?.memberId;
  const others = (conversation?: DMData['conversations'][number]) =>
    (conversation?.members ?? [])
      .filter(member => member.memberId !== me)
      .map(member => member.member.user.displayName);
  const company = others(data?.conversations.find(entry => entry.id === id));
  const names = company.join(', ');
  const messages = useMemo<ChatMessage[]>(
    () =>
      (data?.messages ?? []).map(message => ({
        id: message.id,
        body: message.body,
        createdAt: message.createdAt,
        isMine: message.senderMemberId === me,
        sender: {
          memberId: message.senderMemberId,
          displayName: message.sender?.user.displayName ?? '',
        },
        pending: message.id.startsWith('pending-'),
        isPinned: false,
        isSavedByMe: false,
        reactions: [],
        attachments: [],
      })),
    [data?.messages, me],
  );
  useEffect(() => {
    if (names) onTitle(names);
  }, [names, onTitle]);
  useEffect(() => {
    if (!id || !supabase) return;
    const channel = supabase
      .channel(`dm:${id}`, { config: { private: true } })
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `conversationId=eq.${id}`,
        },
        () => {
          void refresh();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [id, supabase, refresh]);
  const send = async () => {
    if (!id || !body.trim() || busy) return;
    const text = body;
    const previous = getCached<DMData>(path);
    if (previous)
      setCached(path, {
        ...previous,
        messages: [
          ...previous.messages,
          {
            id: `pending-${Date.now()}`,
            body: text,
            createdAt: new Date().toISOString(),
            senderMemberId: session!.memberId,
            sender: { user: { displayName: session!.user.displayName } },
          },
        ],
      });
    setBody('');
    setBusy(true);
    try {
      await action('dm-send', id, undefined, { body: text });
      await refresh();
    } catch (problem) {
      if (previous) setCached(path, previous);
      setBody(text);
      notifyError(problem);
    } finally {
      setBusy(false);
    }
  };
  if (!id) {
    const members = [...(data?.members ?? [])].sort((a, b) =>
      a.user.displayName.localeCompare(b.user.displayName, getLocale()),
    );
    const wanted = search.trim().toLocaleLowerCase(getLocale());
    const found = members.filter(member =>
      member.user.displayName.toLocaleLowerCase(getLocale()).includes(wanted),
    );
    return (
      <>
        <Page
          onRefresh={refresh}
          fab={
            session?.permissions.includes('dms.send') && members.length ? (
              <FAB
                label={t('New message')}
                testID="dm-new"
                onPress={() => {
                  setSearch('');
                  setPicking(true);
                }}
              />
            ) : undefined
          }
        >
          {error ? (
            <ErrorBanner
              message={error}
              retry={() => {
                void refresh();
              }}
            />
          ) : null}
          {!data && !error ? <Skeleton /> : null}
          <ListGroup>
            {data?.conversations.map(conversation => {
              const title = others(conversation).join(', ') || t('Conversation');
              return (
                <ListRow
                  key={conversation.id}
                  title={title}
                  leading={<Avatar name={title} size={40} />}
                  onPress={() => navigate({ name: 'dms', id: conversation.id })}
                />
              );
            })}
          </ListGroup>
          {data && !data.conversations.length ? (
            <EmptyState
              icon="mail"
              title={t('A private place to talk')}
              body={t('Choose a family member to start a conversation.')}
            />
          ) : null}
        </Page>
        {picking ? (
          <BottomSheet
            title={t('New message')}
            closeLabel={t('Close')}
            onClose={() => setPicking(false)}
          >
            {/* A handful of people is quicker to read than to search. */}
            {members.length > 6 ? (
              <SearchField
                value={search}
                onChangeText={setSearch}
                placeholder={t('Search members')}
              />
            ) : null}
            <SheetRows>
              {found.map(member => (
                <ListRow
                  key={member.id}
                  title={member.user.displayName}
                  leading={<Avatar name={member.user.displayName} size={40} />}
                  disabled={busy}
                  testID={`dm-member-${member.id}`}
                  onPress={() => {
                    setBusy(true);
                    void action<{ id: string }>('dm-start', member.id)
                      .then(result => {
                        setPicking(false);
                        navigate({ name: 'dms', id: result.id });
                      })
                      .catch(notifyError)
                      .finally(() => setBusy(false));
                  }}
                />
              ))}
            </SheetRows>
            {!found.length ? (
              <AppText tone="muted">{t('No one matches.')}</AppText>
            ) : null}
          </BottomSheet>
        ) : null}
      </>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <Banner error={error} retry={refresh} />
      <MessageList
        messages={messages}
        loading={!data && !error}
        onRefresh={refresh}
        // The app bar already says who the other person is.
        showSenders={company.length > 1}
        emptyTitle={t('Say hello')}
        emptyBody={t('Only the participants can read this conversation.')}
      />
      {session?.permissions.includes('dms.send') ? (
        <Composer
          placeholder={t('Write a private message')}
          value={body}
          onChangeText={setBody}
          busy={busy}
          onSend={() => {
            void send();
          }}
        />
      ) : null}
    </View>
  );
}
