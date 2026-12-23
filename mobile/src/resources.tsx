import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from 'react-native';
import { useAction, useClient, useResource } from './client';
import type {
  Field,
  Notification,
  Route,
  Values,
} from './types';
import { routeForPath, toMultipart } from './model';

import {
  Avatar,
  Button,
  Card,
  Empty,
  ErrorBanner,
  FormModal,
  Input,
  Label,
  Busy,
  Row,
  notifyError,
  styles,
  usePalette,
} from './ui';

import { getLocale, LOCALES, LOCALE_LABELS, t } from './i18n';
import { preferenceLabel } from './labels';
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
      {data?.length ? (
        <Button
          quiet
          style={{ alignSelf: 'flex-end' }}
          onPress={() => {
            void read();
          }}
        >
          {t('Read all')}
        </Button>
      ) : null}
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
            <Label muted>{new Date(item.createdAt).toLocaleString(getLocale())}</Label>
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
        {selected ? (
          <Card>
            {selected.fields.map(field => (
              <Row
                key={field.name}
                title={field.label}
                body={preferenceLabel(
                  field,
                  session?.preferences[section!]?.[field.name] ??
                    selected.defaults[field.name],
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
                  <Label heading>{user.displayName}</Label>
                  <Label muted>{user.email}</Label>
                </View>
              </View>
              <Button secondary onPress={() => setProfile(true)}>
                {t('Edit profile')}
              </Button>
            </Card>
            <Card>
              <Label heading>{t('Your preferences')}</Label>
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
              <Label heading>{t('Your access')}</Label>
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
              <Label heading>{t('Connection & sessions')}</Label>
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
              <Label heading>{t('About Famora')}</Label>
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
  onTitle,
}: {
  section?: string;
  navigate: Navigate;
  /** Names the app bar after the section, which the server titles. */
  onTitle: (title: string) => void;
}) {
  const { data, loading, error, refresh } = useResource<AdminData>(
    `admin/${section}`,
  );
  const title = data?.title;
  useEffect(() => {
    if (title) onTitle(title);
  }, [title, onTitle]);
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
              <Label heading>{item.title}</Label>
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
              <Label heading>{item.title}</Label>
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
