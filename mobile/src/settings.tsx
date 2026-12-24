import React, { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { useClient } from './client';
import {
  AppText,
  Avatar,
  BottomSheet,
  ListGroup,
  ListRow,
  Page,
  SectionHeader,
  SwitchRow,
} from './components';
import { LOCALES, LOCALE_LABELS, t } from './i18n';
import { Icon } from './icons';
import { optionLabel, permissionLabel, preferenceLabel } from './labels';
import { initialValues, toMultipart } from './model';
import { NotificationSettingsScreen } from './notifications/NotificationSettings';
import type { Navigate } from './resources';
import { MyStatusRow } from './status/StatusSheet';
import { space, usePalette } from './theme';
import type { AppSession, Field, Values } from './types';
import { ChoiceSheet, FormModal, notifyError } from './ui';
import { UpdateSettings, useUpdates } from './updater';

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={{ gap: space.sm }}>
      <SectionHeader title={title} />
      <ListGroup>{children}</ListGroup>
      {note ? (
        <AppText role="secondary" tone="muted">
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

/** Everything stored for a section, with its defaults filled in. */
const stored = (session: AppSession, section: string): Values => {
  const { fields, defaults } = session.preferenceSections[section];
  return initialValues(fields, { ...defaults, ...session.preferences[section] });
};

/** One section of preferences. Each change is saved as it is made. */
function PreferenceSection({ section }: { section: string }) {
  const { session, api, refreshSession } = useClient();
  /** What was just chosen, until the server has it. */
  const [chosen, setChosen] = useState<Values>({});
  const [open, setOpen] = useState<Field | null>(null);
  const queue = useRef(Promise.resolve());
  const latest = useRef<Record<string, number>>({});
  if (!session) return null;
  const { fields } = session.preferenceSections[section];
  const values = { ...stored(session, section), ...chosen };

  const change = (name: string, value: string | boolean) => {
    if (values[name] === value) return;
    const turn = (latest.current[name] ?? 0) + 1;
    latest.current[name] = turn;
    setChosen(current => ({ ...current, [name]: value }));
    // The server replaces a whole section, so changes go one after the other
    // and each one starts from what is stored by then.
    queue.current = queue.current.then(async () => {
      try {
        const fresh = await api<AppSession>('session');
        await api(`preferences/${section}`, {
          method: 'POST',
          body: toMultipart({ ...stored(fresh, section), [name]: value }),
        });
        await refreshSession();
      } catch (problem) {
        notifyError(problem);
      }
      if (latest.current[name] !== turn) return;
      setChosen(current => {
        const rest = { ...current };
        delete rest[name];
        return rest;
      });
    });
  };
  return (
    <Page>
      <ListGroup>
        {fields.map(field =>
          field.type === 'checkbox' ? (
            <SwitchRow
              key={field.name}
              testID={`preference-${field.name}`}
              title={field.label}
              value={values[field.name] === true}
              onChange={value => change(field.name, value)}
            />
          ) : (
            <ListRow
              key={field.name}
              testID={`preference-${field.name}`}
              title={field.label}
              detail={preferenceLabel(field, values[field.name])}
              onPress={() => setOpen(field)}
            />
          ),
        )}
      </ListGroup>
      {open ? (
        <ChoiceSheet
          title={open.label}
          value={String(values[open.name] ?? '')}
          options={(open.options ?? []).map(option => ({
            value: option,
            label: optionLabel(option),
          }))}
          onClose={() => setOpen(null)}
          onChange={value => change(open.name, value)}
        />
      ) : null}
    </Page>
  );
}

export function SettingsScreen({ section, navigate }: { section?: string; navigate: Navigate }) {
  const { session, api, refreshSession, logout, server, connect } = useClient();
  const { state: updateState } = useUpdates();
  const c = usePalette();
  const [profile, setProfile] = useState(section === 'profile');
  const [serverEditor, setServerEditor] = useState(false);
  const [access, setAccess] = useState(false);
  if (!session) return null;
  if (section === 'notifications') return <NotificationSettingsScreen />;
  if (section && session.preferenceSections[section])
    return <PreferenceSection section={section} />;

  const user = session.user;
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
  const profileValues: Values = {
    displayName: user.displayName,
    phone: user.phone || '',
    bio: user.bio || '',
    birthday: user.birthday?.slice(0, 10) || '',
    timezone: user.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    language: user.language || 'en',
  };
  /** What a section is set to, where that is a choice and not a switch. */
  const summary = (key: string) => {
    const values = stored(session, key);
    return session.preferenceSections[key].fields
      .filter(field => field.type !== 'checkbox')
      .map(field => preferenceLabel(field, values[field.name]))
      .slice(0, 2)
      .join(' · ');
  };
  return (
    <>
      <Page>
        <Section title={t('Profile')}>
          <ListRow
            testID="settings-profile"
            title={user.displayName}
            detail={user.email}
            leading={<Avatar name={user.displayName} url={user.avatarUrl} />}
            accessibilityLabel={`${t('Edit profile')}, ${user.displayName}, ${user.email}`}
            onPress={() => setProfile(true)}
          />
          <MyStatusRow />
        </Section>
        <Section title={t('Preferences')}>
          {Object.entries(session.preferenceSections).map(([key, config]) => (
            <ListRow
              key={key}
              testID={`settings-${key}`}
              title={config.title}
              detail={summary(key) || undefined}
              onPress={() => navigate({ name: 'settings', section: key })}
            />
          ))}
        </Section>
        <Section
          title={t('Your access')}
          note={t(
            'Your Google account must remain approved by a family administrator. Permissions are checked by the server for every action.',
          )}
        >
          <ListRow title={session.family.name} detail={optionLabel(session.role)} />
          <ListRow
            testID="settings-permissions"
            title={t('View your permissions')}
            onPress={() => setAccess(true)}
          />
        </Section>
        <Section title={t('Connection')}>
          <ListRow
            testID="settings-server"
            title={t('Change server')}
            detail={server}
            onPress={() => setServerEditor(true)}
          />
          <ListRow
            danger
            testID="settings-sign-out"
            title={t('Sign out of this device')}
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
          />
        </Section>
        <UpdateSettings />
        <Section
          title={t('About')}
          note={t(
            'Family planning, conversations and shared memories in one place. This Android app uses native phone controls and encrypted Android Keystore session storage.',
          )}
        >
          <ListRow
            title="Famora"
            detail={t('Version {version}', { version: updateState.currentVersion || '—' })}
          />
        </Section>
      </Page>
      {access ? (
        <BottomSheet title={t('Your permissions')} onClose={() => setAccess(false)}>
          {session.permissions.length ? (
            [...session.permissions]
              // A newer server may know permissions this version cannot name.
              .map(key => permissionLabel(key) ?? key)
              .filter((label, index, all) => all.indexOf(label) === index)
              .map(label => (
                <View
                  key={label}
                  accessible
                  style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}
                >
                  <Icon name="check" color={c.primary} />
                  <AppText style={{ flex: 1 }}>{label}</AppText>
                </View>
              ))
          ) : (
            <AppText tone="muted">{t('No active permissions.')}</AppText>
          )}
        </BottomSheet>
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
