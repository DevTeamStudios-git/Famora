import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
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
  Card,
  ErrorBanner,
  FamoraMark,
  FormModal,
  Icon,
  IconButton,
  Label,
  Busy,
  Row,
  notifyError,
  styles,
  usePalette,
} from './ui';
import { useClient } from './client';
import { WorkspaceScreen } from './workspace';
import { AgendaScreen, EventScreen } from './agenda';
import { ChatScreen, DMScreen } from './chat';
import {
  AdminScreen,
  HomeScreen,
  MembersScreen,
  NotificationsScreen,
  SearchScreen,
  SettingsScreen,
} from './resources';
import type { Route } from './types';
import { GamesHome, JoinGame } from './games/screens';
import { GameResults, GameScreen } from './games/live';
import { QuizLibrary, QuizPage } from './games/library';
import { QuizBuilder } from './games/builder';

import { t, useLocale } from './i18n';
export default function Famora() {
  // Re-render every screen when the language changes.
  useLocale();
  const { session, loading, error, login, connect, server } = useClient();
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  const [serverEditor, setServerEditor] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const c = usePalette();
  const route = stack[stack.length - 1];
  const navigate = (next: Route) =>
    setStack(current => {
      const previous = current[current.length - 1];
      if (
        previous.name === next.name &&
        previous.id === next.id &&
        previous.kind === next.kind &&
        previous.section === next.section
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
  const tab = (name: string) => guarded(() => setStack([{ name }]));
  const back = () =>
    guarded(() =>
      setStack(current => (current.length > 1 ? current.slice(0, -1) : current)),
    );
  useEffect(() => {
    setStack([{ name: 'home' }]);
  }, [session?.user.id]);
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length > 1) {
        back();
        return true;
      }
      if (route.name !== 'home') {
        tab('home');
        return true;
      }
      return false;
    });
    return () => listener.remove();
    // `back` and `tab` only use refs and state setters, so old ones still work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stack.length, route.name]);
  const permitted = (permission: string, feature?: string) =>
    !!session?.permissions.includes(permission) &&
    (!feature ||
      session.features.find(flag => flag.key === feature)?.enabled !== false);
  const active =
    route.name === 'workspace'
      ? 'more'
      : ['home', 'chat', 'agenda'].includes(route.name)
      ? route.name
      : 'more';
  // The quiz builder brings its own bars and uses the whole screen.
  const fullScreen =
    route.name === 'game-quiz-edit' && permitted('games.create', 'games');
  const content = () => {
    switch (route.name) {
      case 'home':
        return <HomeScreen navigate={navigate} />;
      case 'workspace':
        return route.kind && session?.modules[route.kind] ? (
          <WorkspaceScreen key={route.kind} kind={route.kind} />
        ) : (
          <Unavailable />
        );
      case 'agenda':
        return permitted('agenda.read', 'agenda') ? (
          <AgendaScreen navigate={navigate} />
        ) : (
          <Unavailable />
        );
      case 'event':
        return route.item ? (
          <EventScreen event={route.item} navigate={navigate} back={back} />
        ) : (
          <Unavailable />
        );
      case 'chat':
        return permitted('chat.read', 'chat') ? (
          <ChatScreen />
        ) : (
          <Unavailable />
        );
      case 'dms':
        return permitted('dms.read', 'dms') ? (
          <DMScreen
            key={route.id || 'list'}
            id={route.id}
            navigate={navigate}
          />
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
        return <SearchScreen navigate={navigate} />;
      case 'games':
        return permitted('games.play', 'games') ? (
          <GamesHome navigate={navigate} replace={replace} />
        ) : (
          <Unavailable />
        );
      case 'game-join':
        return permitted('games.play', 'games') ? (
          <JoinGame initialCode={route.id} replace={replace} back={back} />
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
          />
        );
      case 'admin':
        return permitted('admin_panel.access') ? (
          <AdminScreen
            key={route.section || 'overview'}
            section={route.section}
            navigate={navigate}
          />
        ) : (
          <Unavailable />
        );
      default:
        return (
          <ScrollView contentContainerStyle={styles.content}>
            <Label large>{t('More for your family')}</Label>
            <Card>
              {Object.entries(session?.modules || {}).map(([kind, tool]) => (
                <Row
                  key={kind}
                  testID={`tool-${kind}`}
                  title={tool.title}
                  body={
                    kind === 'personal'
                      ? t('Only you can read these notes')
                      : undefined
                  }
                  onPress={() => navigate({ name: 'workspace', kind })}
                />
              ))}
            </Card>
            <Card>
              {permitted('games.play', 'games') ? (
                <Row
                  testID="tool-games"
                  title={t('Playroom')}
                  body={t('Live family quizzes')}
                  onPress={() => navigate({ name: 'games' })}
                />
              ) : null}
              {permitted('dms.read', 'dms') ? (
                <Row
                  title={t('Direct messages')}
                  body={t('Private conversations with your family')}
                  onPress={() => navigate({ name: 'dms' })}
                />
              ) : null}
              {permitted('members.read') ? (
                <Row
                  title={t('Family members')}
                  onPress={() => navigate({ name: 'members' })}
                />
              ) : null}
              {permitted('notifications.read') ? (
                <Row
                  title={t('Notifications')}
                  onPress={() => navigate({ name: 'notifications' })}
                />
              ) : null}
              <Row
                title={t('Search')}
                onPress={() => navigate({ name: 'search' })}
              />
              <Row
                title={t('Settings')}
                onPress={() => navigate({ name: 'settings' })}
              />
              {permitted('admin_panel.access') ? (
                <Row
                  title={t('Family administration')}
                  onPress={() =>
                    navigate({ name: 'admin', section: 'overview' })
                  }
                />
              ) : null}
            </Card>
          </ScrollView>
        );
    }
  };
  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={{ flex: 1, backgroundColor: c.background }}
    >
      <StatusBar
        barStyle={c.dark ? 'light-content' : 'dark-content'}
      />
      {!session ? (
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
              <Button quiet onPress={() => setServerEditor(true)}>
                {t('Server settings')}
              </Button>
            </>
          )}
        </ScrollView>
      ) : (
        <>
          {fullScreen ? null : (
            <View
              style={[
                styles.row,
                {
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  minHeight: 60,
                  borderBottomWidth: 1,
                  borderBottomColor: c.line,
                },
              ]}
            >
              {stack.length > 1 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('Back')}
                  onPress={back}
                  style={{
                    width: 44,
                    height: 44,
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: [{ rotate: '180deg' }],
                  }}
                >
                  <Icon name="chevron-right" color={c.text} />
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Famora home')}
                onPress={() => tab('home')}
                style={[styles.row, { flex: 1 }]}
              >
                <FamoraMark />
                <Text style={{ color: c.text, fontSize: 18, fontWeight: '500' }}>
                  {t('Famora')}
                </Text>
              </Pressable>
              <IconButton
                icon="search"
                label={t('Search')}
                onPress={() => navigate({ name: 'search' })}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Your profile and settings')}
                onPress={() => navigate({ name: 'settings' })}
              >
                <Avatar
                  name={session.user.displayName}
                  url={session.user.avatarUrl}
                  size={34}
                />
              </Pressable>
            </View>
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
          </View>
          {fullScreen ? null : (
            <View
              style={{
                flexDirection: 'row',
                paddingVertical: 6,
                paddingHorizontal: 8,
                borderTopWidth: 1,
                borderTopColor: c.line,
                backgroundColor: c.background,
              }}
            >
              {[
                { key: 'home', label: t('Home'), icon: 'home' as const, show: true },
                {
                  key: 'chat',
                  label: t('Chat'),
                  icon: 'chat' as const,
                  show: permitted('chat.read', 'chat'),
                },
                {
                  key: 'agenda',
                  label: t('Agenda'),
                  icon: 'calendar' as const,
                  show: permitted('agenda.read', 'agenda'),
                },
                { key: 'more', label: t('More'), icon: 'more' as const, show: true },
              ]
                .filter(item => item.show)
                .map(item => (
                  <Pressable
                    key={item.key}
                    accessibilityRole="tab"
                    accessibilityLabel={item.label}
                    accessibilityState={{ selected: active === item.key }}
                    testID={`tab-${item.key}`}
                    onPress={() => tab(item.key)}
                    style={{
                      flex: 1,
                      alignItems: 'center',
                      gap: 3,
                      paddingVertical: 4,
                    }}
                  >
                    <View
                      style={{
                        position: 'absolute',
                        top: -7,
                        width: 24,
                        height: 2,
                        borderBottomLeftRadius: 2,
                        borderBottomRightRadius: 2,
                        backgroundColor:
                          active === item.key ? c.primary : 'transparent',
                      }}
                    />
                    <Icon
                      name={item.icon}
                      color={active === item.key ? c.text : c.muted}
                    />
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: active === item.key ? '500' : '400',
                        color: active === item.key ? c.text : c.muted,
                      }}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                ))}
            </View>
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
