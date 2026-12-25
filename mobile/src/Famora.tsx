import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Avatar,
  Button,
  ErrorBanner,
  FamoraMark,
  FormModal,
  Label,
  Busy,
  notifyError,
  styles,
  usePalette,
} from './ui';
import { useClient } from './client';
import { WorkspaceScreen } from './workspace';
import { HomeScreen } from './home';
import { AgendaScreen, EventScreen, LinkedEvent } from './agenda';
import { ChatScreen, DMScreen } from './chat';
import { ClockScreen } from './clock/ClockScreen';
import { usePhoneStore } from './personal/PersonalProvider';
import { AdminScreen } from './admin';
import { MembersScreen, navigatePath, SearchScreen } from './resources';
import { useNotifications } from './notifications/context';
import { NotificationBanner } from './notifications/NotificationBanner';
import { NotificationsScreen } from './notifications/NotificationsScreen';
import { useOpened } from './notifications/useOpened';
import { SettingsScreen } from './settings';
import type { Route } from './types';
import { ChessHome } from './games/chess/ChessHome';
import { UnoHome } from './games/uno/UnoHome';
import { PlayroomHub } from './games/hub';
import { HistoryScreen } from './games/HistoryScreen';
import { GamesHome, JoinGame } from './games/screens';
import { TableScreen } from './games/table/TableScreen';
import { GameResults, GameScreen } from './games/live';
import { QuizLibrary, QuizPage } from './games/library';
import { QuizBuilder } from './games/builder';

import { t, useLocale } from './i18n';
import { AppBar, useKeyboardOpen, type BarAction } from './components';
import { DeletedScreen } from './shared/DeletedScreen';
import { PostScreen } from './shared/PostScreen';
import { SharedScreen } from './shared/SharedScreen';
import { longDate } from './labels';
import { MoreScreen } from './navigation/MoreScreen';
import { TabBar } from './navigation/TabBar';
import { hidesTabs, tabOf, tabsFor, titleFor } from './navigation/routes';
import { STATUS_LABELS } from './status/common/status';
import { useStatuses } from './status/context';
import { TARGET } from './theme';

export default function Famora() {
  // Re-render every screen when the language changes.
  useLocale();
  const { session, loading, error, login, connect, server } = useClient();
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  const [serverEditor, setServerEditor] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const c = usePalette();
  const route = stack[stack.length - 1];
  const typing = useKeyboardOpen();
  // Alarms are kept on the phone, so they open without a connection.
  const kept = usePhoneStore();
  const [clockOnly, setClockOnly] = useState(false);
  // Some titles only arrive with the screen's data, like a member's name.
  const [named, setNamed] = useState<{ route: Route; title: string; subtitle?: string } | null>(null);
  const onTitle = useCallback(
    (title: string, subtitle?: string) => setNamed({ route, title, subtitle }),
    [route],
  );
  const myState = useStatuses().statuses?.me.state;
  const { unread, read } = useNotifications();
  const { opened, done } = useOpened();
  // Buttons that belong to the open screen, like the chat filter.
  const [own, setOwn] = useState<{ route: Route; actions: BarAction[] } | null>(null);
  const onActions = useCallback(
    (actions: BarAction[]) => setOwn({ route, actions }),
    [route],
  );
  // What is typed in the bar of a list; gone once another screen opens.
  const [find, setFind] = useState<{ route: Route; query: string } | null>(null);
  const query = find?.route === route ? find.query : null;
  const navigate = (next: Route) =>
    setStack(current => {
      const previous = current[current.length - 1];
      if (
        previous.name === next.name &&
        previous.id === next.id &&
        previous.kind === next.kind &&
        previous.section === next.section &&
        previous.message === next.message
      )
        return current;
      return [...current, next];
    });
  /** Swaps the current screen (e.g. join → game) so Back skips it. */
  const replace = useCallback(
    (next: Route) => setStack(current => [...current.slice(0, -1), next]),
    [],
  );
  // A live game may ask before the user leaves it (see GameScreen).
  const backGuard = useRef<((proceed: () => void) => boolean) | null>(null);
  const setBackGuard = useCallback(
    (guard: ((proceed: () => void) => boolean) | null) => {
      backGuard.current = guard;
    },
    [],
  );
  const guarded = (go: () => void) => {
    if (backGuard.current?.(go)) return;
    go();
  };
  const tab = (next: Route) => guarded(() => setStack([next]));
  const back = () =>
    guarded(() =>
      setStack(current => (current.length > 1 ? current.slice(0, -1) : current)),
    );
  useEffect(() => {
    setStack([{ name: 'home' }]);
  }, [session?.user.id]);
  const ready = !!session;
  useEffect(() => {
    // A tapped notification waits for the session, and comes after the reset above.
    if (!opened || !ready) return;
    done();
    if (opened.id && opened.id !== 'test') void read({ id: opened.id }).catch(() => {});
    guarded(() => navigatePath(opened.link, navigate));
    // The rest only uses refs and state setters, so old ones still work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, ready]);
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!ready && clockOnly) {
        setClockOnly(false);
        return true;
      }
      // Closing the family search leaves its screen; a list only stops searching.
      if (query !== null && route.name !== 'search') {
        setFind(null);
        return true;
      }
      if (stack.length > 1) {
        back();
        return true;
      }
      if (route.name !== 'home') {
        tab({ name: 'home' });
        return true;
      }
      return false;
    });
    return () => listener.remove();
    // `back` and `tab` only use refs and state setters, so old ones still work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stack.length, route.name, query !== null, ready, clockOnly]);
  const permitted = (permission: string, feature?: string) =>
    !!session?.permissions.includes(permission) &&
    (!feature ||
      session.features.find(flag => flag.key === feature)?.enabled !== false);
  // The quiz builder brings its own bars and uses the whole screen.
  const fullScreen =
    route.name === 'game-quiz-edit' && permitted('games.create', 'games');
  // A family list searches itself instead of opening the family search.
  const list = route.name === 'workspace' && route.kind && session?.modules[route.kind];
  const searching = list
    ? t('Search {title}', { title: list.title })
    : route.name === 'shared' && permitted('shared.read', 'shared')
    ? t('Search titles, descriptions and tags')
    : null;
  const content = () => {
    switch (route.name) {
      case 'home':
        return session ? (
          <HomeScreen session={session} permitted={permitted} navigate={navigate} />
        ) : null;
      case 'workspace':
        return route.kind && session?.modules[route.kind] ? (
          <WorkspaceScreen
            key={`${route.kind}:${route.id ?? ''}`}
            kind={route.kind}
            open={route.id}
            query={query ?? ''}
          />
        ) : (
          <Unavailable />
        );
      case 'shared':
        return permitted('shared.read', 'shared') ? (
          <SharedScreen
            route={route}
            query={query ?? ''}
            navigate={navigate}
            onActions={onActions}
          />
        ) : (
          <Unavailable />
        );
      case 'shared-post':
        return route.id && permitted('shared.read', 'shared') ? (
          <PostScreen
            key={route.id}
            id={route.id}
            editing={route.section === 'edit'}
            back={back}
            onTitle={onTitle}
            onActions={onActions}
          />
        ) : (
          <Unavailable />
        );
      case 'shared-deleted':
        return permitted('shared.read', 'shared') ? <DeletedScreen /> : <Unavailable />;
      case 'agenda':
        return permitted('agenda.read', 'agenda') ? (
          <AgendaScreen route={route} navigate={navigate} replace={replace} />
        ) : (
          <Unavailable />
        );
      case 'event':
        return route.item ? (
          <EventScreen event={route.item} navigate={navigate} back={back} />
        ) : route.id && permitted('agenda.read', 'agenda') ? (
          <LinkedEvent key={route.id} id={route.id} navigate={navigate} back={back} />
        ) : (
          <Unavailable />
        );
      case 'chat':
        return permitted('chat.read', 'chat') ? (
          <ChatScreen key={route.message || 'chat'} focus={route.message} onActions={onActions} />
        ) : (
          <Unavailable />
        );
      case 'dms':
        return permitted('dms.read', 'dms') ? (
          <DMScreen
            key={`${route.id || 'list'}:${route.message || ''}`}
            id={route.id}
            focus={route.message}
            onActions={onActions}
            navigate={navigate}
            onTitle={onTitle}
          />
        ) : (
          <Unavailable />
        );
      case 'clock':
        return session?.features.find(flag => flag.key === 'clock')?.enabled !== false ? (
          <ClockScreen />
        ) : (
          <Unavailable />
        );
      case 'notifications':
        return permitted('notifications.read') ? (
          <NotificationsScreen navigate={navigate} />
        ) : (
          <Unavailable />
        );
      case 'members':
        return permitted('members.read') ? <MembersScreen /> : <Unavailable />;
      case 'search':
        return <SearchScreen query={query ?? ''} navigate={navigate} />;
      case 'games':
        return permitted('games.play', 'games') ? (
          <PlayroomHub navigate={navigate} />
        ) : (
          <Unavailable />
        );
      case 'game-table':
        return route.id && permitted('games.play', 'games') ? (
          <TableScreen key={route.id} id={route.id} replace={replace} back={back} onTitle={onTitle} />
        ) : (
          <Unavailable />
        );
      case 'game-chess':
        return permitted('games.play', 'games') ? <ChessHome navigate={navigate} /> : <Unavailable />;
      case 'game-uno':
        return permitted('games.play', 'games') ? <UnoHome navigate={navigate} /> : <Unavailable />;
      case 'game-history':
        return permitted('games.play', 'games') ? (
          <HistoryScreen
            initial={(['QUIZORA', 'CHESS', 'UNO'] as const).find(game => game === route.kind) ?? null}
            navigate={navigate}
          />
        ) : (
          <Unavailable />
        );
      case 'game-quizora':
        return permitted('games.play', 'games') ? (
          <GamesHome navigate={navigate} replace={replace} />
        ) : (
          <Unavailable />
        );
      case 'game-join':
        return permitted('games.play', 'games') ? (
          <JoinGame
            initialCode={route.id}
            anyGame={route.section === 'any'}
            replace={replace}
            back={back}
          />
        ) : (
          <Unavailable />
        );
      case 'game':
        return route.id && permitted('games.play', 'games') ? (
          <GameScreen
            key={route.id}
            id={route.id}
            replace={replace}
            setBackGuard={setBackGuard}
          />
        ) : (
          <Unavailable />
        );
      case 'game-library':
        return permitted('games.read', 'games') ? (
          <QuizLibrary navigate={navigate} />
        ) : (
          <Unavailable />
        );
      case 'game-quiz':
        return route.id && permitted('games.read', 'games') ? (
          <QuizPage
            key={route.id}
            id={route.id}
            navigate={navigate}
            replace={replace}
            back={back}
          />
        ) : (
          <Unavailable />
        );
      case 'game-quiz-edit':
        return permitted('games.create', 'games') ? (
          <QuizBuilder
            key={route.id ?? 'new'}
            id={route.id}
            onClose={back}
            setBackGuard={setBackGuard}
          />
        ) : (
          <Unavailable />
        );
      case 'game-results':
        return route.id && permitted('games.read', 'games') ? (
          <GameResults key={route.id} id={route.id} navigate={navigate} />
        ) : (
          <Unavailable />
        );
      case 'settings':
        return (
          <SettingsScreen
            key={route.section || 'all'}
            section={route.section}
            navigate={navigate}
          />
        );
      case 'admin':
        return permitted('admin_panel.access') ? (
          <AdminScreen
            key={route.section || 'overview'}
            section={route.section}
            navigate={navigate}
            onTitle={onTitle}
          />
        ) : (
          <Unavailable />
        );
      default:
        return session ? (
          <MoreScreen session={session} permitted={permitted} navigate={navigate} />
        ) : null;
    }
  };
  return (
    // Edge to edge, Android no longer shrinks the window for the keyboard.
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.background }}>
      <SafeAreaView
        // The keyboard already covers the system bar at the bottom.
        edges={typing ? ['top', 'left', 'right'] : ['top', 'left', 'right', 'bottom']}
        style={{ flex: 1 }}
      >
        <StatusBar
          barStyle={c.dark ? 'light-content' : 'dark-content'}
        />
        {!session && kept && clockOnly ? (
          <>
            <AppBar title={t('Clock')} onBack={() => setClockOnly(false)} />
            <ClockScreen />
          </>
        ) : !session ? (
          <ScrollView
            contentContainerStyle={{
              flexGrow: 1,
              padding: 28,
              justifyContent: 'center',
              gap: 22,
            }}
          >
            <FamoraMark size={56} />
            <Label large>{t('Famora')}</Label>
            <Text
              style={{
                fontSize: 30,
                lineHeight: 38,
                color: c.text,
                fontWeight: '500',
              }}
            >
              {t('A little more together.')}
            </Text>
            <Label muted>
              {t('Plans, conversations and family records, kept in one place.')}
            </Label>
            <ErrorBanner
              message={error}
              retry={() => {
                void connect(server).catch(() => {});
              }}
            />
            {loading ? (
              <Busy text={t('Connecting to Famora…')} />
            ) : (
              <>
                <Button
                  disabled={signingIn}
                  onPress={() => {
                    setSigningIn(true);
                    void login()
                      .catch(notifyError)
                      .finally(() => setSigningIn(false));
                  }}
                >
                  {signingIn ? t('Opening Google…') : t('Continue with Google')}
                </Button>
                <Label muted>
                  {t('Sign in with an approved family Google account.')}
                </Label>
                {kept ? (
                  <>
                    <Button quiet onPress={() => setClockOnly(true)}>
                      {t('Open Clock')}
                    </Button>
                    <Label muted>
                      {t('Your alarms ring without a connection, and you can still change them.')}
                    </Label>
                  </>
                ) : null}
                <Button quiet onPress={() => setServerEditor(true)}>
                  {t('Server settings')}
                </Button>
              </>
            )}
          </ScrollView>
        ) : (
          <>
            {fullScreen ? null : (
              <AppBar
                title={named?.route === route ? named.title : titleFor(route, session)}
                subtitle={
                  route.name === 'home'
                    ? longDate(new Date())
                    : named?.route === route
                    ? named.subtitle
                    : undefined
                }
                onBack={stack.length > 1 ? back : undefined}
                search={
                  route.name === 'search'
                    ? {
                        value: query ?? '',
                        placeholder: t('Search your family'),
                        onChange: next => setFind({ route, query: next }),
                        onClose: back,
                      }
                    : searching && query !== null
                    ? {
                        value: query,
                        placeholder: searching,
                        onChange: next => setFind({ route, query: next }),
                        onClose: () => setFind(null),
                      }
                    : undefined
                }
                actions={[
                  ...(own?.route === route ? own.actions : []),
                  ...(searching
                    ? [
                        {
                          icon: 'search' as const,
                          label: searching,
                          testID: 'workspace-search',
                          onPress: () => setFind({ route, query: '' }),
                        },
                      ]
                    : stack.length > 1
                    ? []
                    : [
                        {
                          icon: 'search' as const,
                          label: t('Search'),
                          onPress: () => navigate({ name: 'search' }),
                        },
                        // Elsewhere the More tab carries the number.
                        ...(route.name === 'home' && permitted('notifications.read')
                          ? [
                              {
                                icon: 'bell' as const,
                                label: unread
                                  ? t('Notifications, {count} unread', { count: unread })
                                  : t('Notifications'),
                                badge: unread,
                                testID: 'notifications-bell',
                                onPress: () => navigate({ name: 'notifications' }),
                              },
                            ]
                          : []),
                      ]),
                ]}
              >
                {stack.length > 1 ? null : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={[t('Your profile and settings'), myState && t(STATUS_LABELS[myState])]
                      .filter(Boolean)
                      .join(', ')}
                    onPress={() => navigate({ name: 'settings' })}
                    style={{
                      width: TARGET,
                      height: TARGET,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Avatar
                      name={session.user.displayName}
                      url={session.user.avatarUrl}
                      size={36}
                      status={myState}
                    />
                  </Pressable>
                )}
              </AppBar>
            )}
            {error ? (
              <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
                <ErrorBanner message={error} />
              </View>
            ) : null}
            <View
              style={{
                flex: 1,
                backgroundColor: c.background,
              }}
            >
              {content()}
              <NotificationBanner
                onOpen={link => guarded(() => navigatePath(link, navigate))}
              />
            </View>
            {fullScreen || typing || hidesTabs(route) ? null : (
              <TabBar
                tabs={tabsFor(session, permitted)}
                active={tabOf(stack[0])}
                unread={permitted('notifications.read') ? unread : 0}
                onSelect={next => tab(next.route)}
              />
            )}
          </>
        )}
        {serverEditor ? (
          <FormModal
            title={t('Famora server')}
            fields={[
              {
                name: 'server',
                label: t('HTTPS server address'),
                type: 'url',
                required: true,
              },
            ]}
            values={{ server }}
            onClose={() => setServerEditor(false)}
            onSave={async values => {
              await connect(String(values.server));
              setServerEditor(false);
            }}
          />
        ) : null}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}
function Unavailable() {
  return (
    <View style={styles.content}>
      <Label large>{t('This tool is unavailable')}</Label>
      <Label muted>
        {t('Your family administrator controls access to this tool.')}
      </Label>
    </View>
  );
}
