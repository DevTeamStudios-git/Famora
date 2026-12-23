import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useAction, useClient, useResource } from './client';
import type {
  AgendaEvent,
  Field,
  Notification,
  Route,
  Values,
  Workspace,
} from './types';
import { routeForPath, toMultipart } from './model';

const toolIcons: Record<string, IconName> = {
  tasks: 'tasks',
  notebook: 'notebook',
  personal: 'notebook',
  contacts: 'contacts',
  recipes: 'recipes',
  announcements: 'announcements',
  files: 'files',
  memories: 'memories',
  polls: 'polls',
};
import {
  Avatar,
  Button,
  Card,
  Empty,
  ErrorBanner,
  FormModal,
  Icon,
  type IconName,
  Input,
  Label,
  Busy,
  Row,
  notifyError,
  styles,
  usePalette,
} from './ui';

import { LOCALES, LOCALE_LABELS, t } from './i18n';
import { UpdateSettingsCard, useUpdates } from './updater';
export type Navigate = (route: Route) => void;
export function navigatePath(path: string, navigate: Navigate) {
  if (path.startsWith('/admin'))
    navigate({ name: 'admin', section: path.split('/')[2] || 'overview' });
  else if (path.startsWith('/settings/'))
    navigate({ name: 'settings', section: path.split('/')[2] });
  else {
    const route = routeForPath(path);
    if (route) navigate(route);
  }
}
export function HomeScreen({ navigate }: { navigate: Navigate }) {
  const { session } = useClient();
  const c = usePalette();
  const can = (key: string) => session?.permissions.includes(key);
  const {
    data: tasks,
    loading,
    error,
    refresh,
  } = useResource<Workspace>(session?.modules.tasks ? 'workspace/tasks' : null);
  const { data: events } = useResource<AgendaEvent[]>(
    can('agenda.read') ? 'agenda' : null,
  );
  const { data: announcements } = useResource<Workspace>(
    session?.modules.announcements ? 'workspace/announcements' : null,
  );
  const openTasks =
    tasks?.items.filter(item => item.values.status !== 'COMPLETED') || [];
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={loading && !!tasks}
          onRefresh={() => {
            void refresh();
          }}
          tintColor={c.primary}
        />
      }
    >
      <View
        style={{
          gap: 4,
          paddingBottom: 18,
          borderBottomWidth: 1,
          borderBottomColor: c.line,
        }}
      >
        <Label muted style={{ fontSize: 13 * c.fontScale }}>
          {new Date().toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
          })}
        </Label>
        <Label large>{t('A little more together.')}</Label>
        <Label muted>
          {t('Hi {name}, welcome to {family}.', {
            name: session?.user.displayName.split(' ')[0] ?? '',
            family: session?.family.name ?? '',
          })}
        </Label>
      </View>
      <ErrorBanner message={error} />
      {can('agenda.read') ? (
        <Card>
          <Label style={styles.sectionTitle}>{t('Coming up')}</Label>
          {events?.slice(0, 4).map(event => (
            <Row
              key={`${event.id}-${event.startAt}`}
              title={event.title}
              body={new Date(event.startAt).toLocaleString(undefined, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })}
              onPress={() =>
                navigate({ name: 'event', id: event.id, item: event })
              }
            />
          ))}
          {!events?.length ? <Label muted>{t('No upcoming events.')}</Label> : null}
        </Card>
      ) : null}
      {session?.modules.tasks ? (
        <Card>
          <View style={[styles.row, { justifyContent: 'space-between' }]}>
            <Label style={styles.sectionTitle}>{t('Open tasks')}</Label>
            <Button
              quiet
              onPress={() => navigate({ name: 'workspace', kind: 'tasks' })}
            >
              {t('View all')}
            </Button>
          </View>
          {openTasks.slice(0, 4).map(item => (
            <Row
              key={item.id}
              title={item.title}
              body={item.detail}
              onPress={() => navigate({ name: 'workspace', kind: 'tasks' })}
            />
          ))}
          {!openTasks.length ? (
            <Label muted>{t('Your task list is clear.')}</Label>
          ) : null}
        </Card>
      ) : null}
      {announcements?.items.length ? (
        <Card>
          <Label style={styles.sectionTitle}>{t('Announcements')}</Label>
          {announcements.items.slice(0, 3).map(item => (
            <Row
              key={item.id}
              title={item.title}
              body={item.body}
              onPress={() =>
                navigate({ name: 'workspace', kind: 'announcements' })
              }
            />
          ))}
        </Card>
      ) : null}
      {can('games.play') &&
      session?.features.find(flag => flag.key === 'games')?.enabled !== false ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Playroom')}
          testID="home-playroom"
          onPress={() => navigate({ name: 'games' })}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            padding: 16,
            borderRadius: 20,
            backgroundColor: c.dark ? '#141c29' : '#1f2b3d',
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Icon name="play" color="#f0947d" />
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#f4f1ea', fontSize: 16, fontWeight: '600' }}>
              {t('Playroom')}
            </Text>
            <Text style={{ color: '#b9c2d0', fontSize: 13 }}>
              {t('Join or host a family quiz')}
            </Text>
          </View>
          <Icon name="chevron-right" color="#b9c2d0" size={16} />
        </Pressable>
      ) : null}
      <Label style={styles.sectionTitle}>{t('Shortcuts')}</Label>
      <Card style={{ paddingVertical: 4, gap: 0 }}>
        {Object.entries(session?.modules || {}).map(([kind, tool], index) => (
          <Pressable
            key={kind}
            accessibilityRole="button"
            accessibilityLabel={tool.title}
            onPress={() => navigate({ name: 'workspace', kind })}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              minHeight: 48,
              borderTopWidth: index ? 1 : 0,
              borderTopColor: c.line,
              opacity: pressed ? 0.65 : 1,
            })}
          >
            <Icon name={toolIcons[kind] ?? 'grid'} color={c.muted} />
            <Label style={{ flex: 1 }}>{tool.title}</Label>
            <Icon name="chevron-right" color={c.muted} size={16} />
          </Pressable>
        ))}
      </Card>
    </ScrollView>
  );
}
export function SearchScreen({ navigate }: { navigate: Navigate }) {
  const [query, setQuery] = useState('');
  const [committed, setCommitted] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setCommitted(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const { data, loading, error } = useResource<
    { id: string; title: string; type: string; path: string }[]
  >(committed.length >= 2 ? `search?q=${encodeURIComponent(committed)}` : null);
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Label large>{t('Search Famora')}</Label>
      <Input
        label={t('Search your family')}
        placeholder={t('Tasks, notes, files and events')}
        value={query}
        onChangeText={setQuery}
      />
      <ErrorBanner message={error} />
      {loading && !data ? <Busy text={t('Searching…')} /> : null}
      {committed.length < 2 ? (
        <Empty
          title={t('Find it in one place')}
          body={t('Type at least two characters to search your family workspace.')}
        />
      ) : null}
      {data?.map(item => (
        <Card key={`${item.type}-${item.id}`}>
          <Row
            title={item.title}
            body={item.type}
            onPress={() => navigatePath(item.path, navigate)}
          />
        </Card>
      ))}
      {committed.length >= 2 && !loading && !data?.length ? (
        <Empty title={t('No matches')} body={t('Try a different name or keyword.')} />
      ) : null}
    </ScrollView>
  );
}
export function NotificationsScreen({ navigate }: { navigate: Navigate }) {
  const { data, loading, error, refresh } = useResource<Notification[]>(
    'notifications',
    30000,
  );
  const action = useAction();
  const c = usePalette();
  const read = async (id?: string) => {
    try {
      await action('notifications-read', id);
      await refresh();
    } catch (problem) {
      notifyError(problem);
    }
  };
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={loading && !!data}
          onRefresh={() => {
            void refresh();
          }}
          tintColor={c.primary}
        />
      }
    >
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Label large>{t('Notifications')}</Label>
        <Button
          quiet
          onPress={() => {
            void read();
          }}
        >
          {t('Read all')}
        </Button>
      </View>
      <ErrorBanner message={error} />
      {loading && !data ? <Busy /> : null}
      {data?.map(item => (
        <Pressable
          key={item.id}
          accessibilityRole="button"
          onPress={() => {
            void read(item.id);
            if (item.link) navigatePath(item.link, navigate);
          }}
        >
          <Card
            style={{
              borderLeftWidth: item.readAt ? 1 : 4,
              borderLeftColor: item.readAt ? c.line : c.primary,
            }}
          >
            <Label style={{ fontWeight: item.readAt ? '400' : '600' }}>
              {item.title}
            </Label>
            {item.body ? <Label muted>{item.body}</Label> : null}
            <Label muted>{new Date(item.createdAt).toLocaleString()}</Label>
          </Card>
        </Pressable>
      ))}
      {!loading && !data?.length ? (
        <Empty
          title={t('You’re all caught up')}
          body={t('Family updates will appear here.')}
        />
      ) : null}
    </ScrollView>
  );
}
export function MembersScreen() {
  const { data, loading, error, refresh } = useResource<
    {
      id: string;
      displayRole: string;
      invited?: boolean;
      user: { displayName: string; avatarUrl?: string | null };
    }[]
  >('members');
  const c = usePalette();
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={loading && !!data}
          onRefresh={() => {
            void refresh();
          }}
          tintColor={c.primary}
        />
      }
    >
      <Label large>{t('Your family')}</Label>
      <ErrorBanner message={error} />
      {loading && !data ? <Busy /> : null}
      {data?.map(member => (
        <Card key={member.id}>
          <View style={styles.row}>
            <Avatar
              name={member.user.displayName}
              url={member.user.avatarUrl ?? undefined}
            />
            <View style={{ flex: 1 }}>
              <Label>{member.user.displayName}</Label>
              <Label muted>
                {t(member.displayRole.replaceAll('_', ' '))}
                {member.invited ? ` ${t('· Invited, not signed in yet')}` : ''}
              </Label>
            </View>
          </View>
        </Card>
      ))}
      {!loading && !error && data?.length === 0 ? (
        <Empty
          title={t('No members to show yet')}
          body={t('Approved family accounts appear here as invited until they sign in.')}
        />
      ) : null}
    </ScrollView>
  );
}
export function SettingsScreen({
  section,
}: {
  section?: string;
}) {
  const { session, api, refreshSession, logout, server } = useClient();
  const { state: updateState } = useUpdates();
  const [editor, setEditor] = useState<string | null>(null);
  const [profile, setProfile] = useState(section === 'profile');
  const [serverEditor, setServerEditor] = useState(false);
  const { connect } = useClient();
  const selected = section ? session?.preferenceSections[section] : undefined;
  const savePreferences = async (key: string, values: Values) => {
    await api(`preferences/${key}`, {
      method: 'POST',
      body: toMultipart(values),
    });
    await refreshSession();
    setEditor(null);
  };
  const profileFields: Field[] = [
    { name: 'displayName', label: t('Display name'), required: true },
    { name: 'phone', label: t('Phone') },
    { name: 'bio', label: t('About you'), type: 'textarea' },
    { name: 'birthday', label: t('Birthday'), type: 'date' },
    { name: 'timezone', label: t('Time zone') },
    {
      name: 'language',
      label: t('Language'),
      choices: LOCALES.map(code => ({ value: code, label: LOCALE_LABELS[code] })),
    },
    {
      name: 'avatarUpload',
      label: t('Profile photo (JPEG, PNG or WebP)'),
      type: 'file',
    },
  ];
  const user = session!.user;
  const profileValues: Values = {
    displayName: user.displayName,
    phone: user.phone || '',
    bio: user.bio || '',
    birthday: user.birthday?.slice(0, 10) || '',
    timezone: user.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    language: user.language || 'en',
  };
  return (
    <>
      <ScrollView contentContainerStyle={styles.content}>
        <Label large>{selected?.title || t('Settings')}</Label>
        {selected ? (
          <Card>
            <Label>{selected.title}</Label>
            {selected.fields.map(field => (
              <Row
                key={field.name}
                title={field.label}
                body={String(
                  session?.preferences[section!]?.[field.name] ??
                    selected.defaults[field.name] ??
                    'Default',
                )}
              />
            ))}
            <Button onPress={() => setEditor(section!)}>
              {t('Edit preferences')}
            </Button>
          </Card>
        ) : (
          <>
            <Card>
              <View style={styles.row}>
                <Avatar
                  name={user.displayName}
                  url={user.avatarUrl}
                  size={58}
                />
                <View style={{ flex: 1 }}>
                  <Label style={styles.sectionTitle}>{user.displayName}</Label>
                  <Label muted>{user.email}</Label>
                </View>
              </View>
              <Button secondary onPress={() => setProfile(true)}>
                {t('Edit profile')}
              </Button>
            </Card>
            <Card>
              <Label style={styles.sectionTitle}>{t('Your preferences')}</Label>
              {Object.entries(session?.preferenceSections || {}).map(
                ([key, config]) => (
                  <Row
                    key={key}
                    title={config.title}
                    onPress={() => setEditor(key)}
                  />
                ),
              )}
            </Card>
            <Card>
              <Label style={styles.sectionTitle}>{t('Your access')}</Label>
              <Label>
                {session?.family.name} · {t(session?.role.replaceAll('_', ' ') ?? '')}
              </Label>
              <Label muted>
                {t('Your Google account must remain approved by a family administrator. Permissions are checked by the server for every action.')}
              </Label>
              <Button
                secondary
                onPress={() =>
                  Alert.alert(
                    t('Your permissions'),
                    session?.permissions.join('\n') || t('No active permissions.'),
                  )
                }
              >
                {t('View your permissions')}
              </Button>
            </Card>
            <Card>
              <Label style={styles.sectionTitle}>{t('Connection & sessions')}</Label>
              <Label muted>{server}</Label>
              <Button secondary onPress={() => setServerEditor(true)}>
                {t('Change server')}
              </Button>
              <Button
                quiet
                onPress={() =>
                  Alert.alert(
                    t('Sign out?'),
                    t('Your encrypted session will be removed from this device.'),
                    [
                      { text: t('Cancel'), style: 'cancel' },
                      {
                        text: t('Sign out'),
                        onPress: () => {
                          void logout().catch(notifyError);
                        },
                      },
                    ],
                  )
                }
              >
                {t('Sign out of this device')}
              </Button>
            </Card>
            <UpdateSettingsCard />
            <Card>
              <Label style={styles.sectionTitle}>{t('About Famora')}</Label>
              <Label muted>
                {t('Family planning, conversations and shared memories in one place. This Android app uses native phone controls and encrypted Android Keystore session storage.')}
              </Label>
              <Label muted>
                {t('Famora {version} · React Native', {
                  version: updateState.currentVersion || '—',
                })}
              </Label>
            </Card>
          </>
        )}
      </ScrollView>
      {editor && session?.preferenceSections[editor] ? (
        <FormModal
          title={session.preferenceSections[editor].title}
          fields={session.preferenceSections[editor].fields}
          values={{
            ...session.preferenceSections[editor].defaults,
            ...session.preferences[editor],
          }}
          onClose={() => setEditor(null)}
          onSave={async values => savePreferences(editor, values)}
        />
      ) : null}
      {profile ? (
        <FormModal
          title={t('Your profile')}
          fields={profileFields}
          values={profileValues}
          editing
          onClose={() => setProfile(false)}
          onSave={async (values, files) => {
            await api('profile', {
              method: 'POST',
              body: toMultipart(values, files),
            });
            await refreshSession();
            setProfile(false);
          }}
        />
      ) : null}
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
    </>
  );
}
type AdminForm = {
  title: string;
  action: string;
  fields: Field[];
  values: Values;
  submit?: string;
};
type AdminData = {
  title: string;
  forms: AdminForm[];
  items: { id: string; title: string; body: string; path?: string }[];
  links: { title: string; path: string }[];
};
export function AdminScreen({
  section = 'overview',
  navigate,
}: {
  section?: string;
  navigate: Navigate;
}) {
  const { data, loading, error, refresh } = useResource<AdminData>(
    `admin/${section}`,
  );
  const { api, refreshSession } = useClient();
  const [form, setForm] = useState<AdminForm | null>(null);
  const [search, setSearch] = useState('');
  const c = usePalette();
  return (
    <>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={loading && !!data}
            onRefresh={() => {
              void refresh();
            }}
            tintColor={c.primary}
          />
        }
      >
        <Label large>{data?.title || t('Family administration')}</Label>
        <ErrorBanner
          message={error}
          retry={() => {
            void refresh();
          }}
        />
        {loading && !data ? <Busy /> : null}
        {data?.links.length ? (
          <Card>
            {data.links.map(link => (
              <Row
                key={link.path}
                title={link.title}
                onPress={() => navigatePath(link.path, navigate)}
              />
            ))}
          </Card>
        ) : null}
        {(data?.forms.length || 0) > 6 ? (
          <Input
            label={t('Find a setting or family member')}
            value={search}
            onChangeText={setSearch}
          />
        ) : null}
        {data?.forms
          .filter(item =>
            item.title.toLowerCase().includes(search.toLowerCase()),
          )
          .map((item, index) => (
            <Card key={`${item.action}-${item.title}-${index}`}>
              <Label style={styles.sectionTitle}>{item.title}</Label>
              <Button secondary onPress={() => setForm(item)}>
                {item.submit || t('Manage')}
              </Button>
            </Card>
          ))}
        {data?.items
          .filter(item =>
            `${item.title} ${item.body}`
              .toLowerCase()
              .includes(search.toLowerCase()),
          )
          .map(item => (
            <Card key={item.id}>
              <Label style={styles.sectionTitle}>{item.title}</Label>
              <Label muted>{item.body}</Label>
              {item.path ? (
                <Button
                  quiet
                  onPress={() => navigatePath(item.path!, navigate)}
                >
                  {t('Open')}
                </Button>
              ) : null}
            </Card>
          ))}
      </ScrollView>
      {form ? (
        <FormModal
          title={form.title}
          fields={form.fields}
          values={form.values}
          submit={form.submit || t('Save')}
          onClose={() => setForm(null)}
          onSave={async values => {
            await api(`admin/${form.action}`, {
              method: 'POST',
              body: toMultipart({ ...form.values, ...values }),
            });
            setForm(null);
            await Promise.all([refresh(), refreshSession()]);
          }}
        />
      ) : null}
    </>
  );
}
