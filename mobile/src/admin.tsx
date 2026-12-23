import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { tKey } from './avatar';
import { useClient, useResource } from './client';
import {
  AppText,
  Avatar,
  BottomSheet,
  EmptyState,
  ErrorState,
  ListGroup,
  ListRow,
  Page,
  SearchField,
  SectionHeader,
  Skeleton,
} from './components';
import { getLocale, t } from './i18n';
import { Icon, type IconName } from './icons';
import { optionLabel, permissionLabel, preferenceLabel } from './labels';
import { toMultipart } from './model';
import { navigatePath, type Navigate } from './resources';
import { space, usePalette } from './theme';
import type { Field, Values } from './types';
import { ErrorBanner, FormModal } from './ui';

type AdminForm = {
  title: string;
  action: string;
  fields: Field[];
  values: Values;
  submit?: string;
};
type AdminItem = { id: string; title: string; body: string; path?: string };
type AdminData = {
  title: string;
  forms: AdminForm[];
  items: AdminItem[];
  links: { title: string; path: string }[];
};

/** The server names some sections by their key only ("audit log"). */
const SECTIONS: Record<string, { title: string; icon: IconName } | undefined> = {
  access: { title: tKey('Family access'), icon: 'lock' },
  members: { title: tKey('Member management'), icon: 'people' },
  roles: { title: tKey('Roles & permissions'), icon: 'shield' },
  tools: { title: tKey('Tools management'), icon: 'grid' },
  family: { title: tKey('Family settings'), icon: 'home' },
  chat: { title: tKey('Chat management'), icon: 'chat' },
  moderation: { title: tKey('Moderation'), icon: 'chat' },
  'audit-log': { title: tKey('Audit log'), icon: 'clock' },
  security: { title: tKey('Security'), icon: 'shield' },
  notifications: { title: tKey('Notifications'), icon: 'bell' },
  agenda: { title: tKey('Agenda'), icon: 'calendar' },
  files: { title: tKey('Files'), icon: 'files' },
  announcements: { title: tKey('Announcements'), icon: 'announcements' },
};
const TOOLS: Record<string, string | undefined> = {
  agenda: tKey('Agenda'),
  chat: tKey('Chat'),
  dms: tKey('Direct messages'),
  tasks: tKey('Tasks'),
  notebook: tKey('Notes'),
  files: tKey('Files'),
  polls: tKey('Polls'),
  contacts: tKey('Contacts'),
  recipes: tKey('Recipes'),
  memories: tKey('Memories'),
  announcements: tKey('Announcements'),
  games: tKey('Playroom'),
};
/** What the audit log records, by its stored code. */
const AUDIT: Record<string, string | undefined> = {
  'admin.whitelist': tKey('Approved a Google account'),
  'admin.access': tKey('Changed account access'),
  'admin.member': tKey('Changed member access'),
  'admin.role': tKey('Changed a role'),
  'admin.grant': tKey('Changed a permission'),
  'admin.feature': tKey('Turned a tool on or off'),
  'admin.family': tKey('Changed family settings'),
  'admin.chat': tKey('Changed chat settings'),
  'chat.delete_any_message': tKey('Deleted a chat message'),
  'games.quiz.delete': tKey('Deleted a quiz'),
  'games.session.end': tKey('Ended a game'),
  'games.session.takeover': tKey('Took over as host'),
  'games.session.unlock': tKey('Unlocked a game'),
};
/** Texts the server sends in English only. */
const SERVER_TEXT = new Set<string>([
  tKey('Approved Google accounts'),
  tKey('Approved accounts'),
  tKey('Member access'),
  tKey('Your sessions'),
  tKey('Notification preferences'),
  tKey('Family Chief'),
  tKey('Co-Family Chief'),
  tKey('Member'),
  tKey(
    'Access requires an approved Google account and active family membership. Administrative changes are recorded.',
  ),
]);
const RESULTS: Record<string, string | undefined> = {
  SUCCESS: tKey('Done'),
  success: tKey('Done'),
  DENIED: tKey('Refused'),
  denied: tKey('Refused'),
  FAILURE: tKey('Failed'),
  failure: tKey('Failed'),
};
const ISO = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

/** One part of an item's text: a role, a state, a date, a permission. */
function readable(part: string): string {
  const known = RESULTS[part];
  if (known) return t(known);
  if (SERVER_TEXT.has(part)) return t(part);
  if (part === 'ACTIVE' || part === 'DISABLED') return optionLabel(part);
  if (ISO.test(part))
    return new Date(part).toLocaleString(getLocale(), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  const [, key, state] = /^([a-z_.]+): (allowed|denied)$/.exec(part) ?? [];
  if (key)
    return `${permissionLabel(key) ?? key}: ${
      state === 'allowed' ? t('Always allow') : t('Never allow')
    }`;
  return part;
}
/** The lines of an item's text, as the parts they are made of. */
export const itemLines = (body: string): string[][] =>
  body
    .split('\n')
    .filter(Boolean)
    .map(line => line.split(' · ').map(readable));

const linkOf = (path: string) =>
  path.startsWith('/admin/') ? SECTIONS[path.slice('/admin/'.length)] : undefined;
const formTitle = (form: AdminForm) => {
  const tool = form.action === 'feature' ? TOOLS[String(form.values.key)] : undefined;
  return tool ? t(tool) : form.title;
};
/** Something to fill in from nothing, not a setting that has a value. */
const creates = (form: AdminForm) =>
  form.fields.some(field => field.required && !form.values[field.name]);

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
  const c = usePalette();
  const { data, error, refresh } = useResource<AdminData>(`admin/${section}`);
  const known = SECTIONS[section]?.title;
  const title = known ? t(known) : data?.title;
  useEffect(() => {
    if (title) onTitle(title);
  }, [title, onTitle]);
  const { api, refreshSession } = useClient();
  const [form, setForm] = useState<AdminForm | null>(null);
  const [person, setPerson] = useState<AdminItem | null>(null);
  const [search, setSearch] = useState('');
  const words = search.trim().toLowerCase();
  const has = (...texts: string[]) => texts.join('\n').toLowerCase().includes(words);

  const items = data?.items ?? [];
  const formsFor = (item: AdminItem) =>
    data?.forms.filter(entry => entry.values.id === item.id) ?? [];
  // A form about someone in the list opens from that person's row.
  const forms = (data?.forms ?? []).filter(
    entry => !items.some(item => item.id === entry.values.id),
  );
  const adding = forms.filter(creates);
  const switches = forms.filter(entry => entry.action === 'feature');
  const settings = forms.filter(entry => !creates(entry) && entry.action !== 'feature');
  const shownSwitches = switches.filter(entry => has(formTitle(entry)));
  const shownItems = items.filter(item =>
    has(itemTitle(item), itemLines(item.body).flat().join('\n')),
  );
  const searchable = section !== 'overview' && items.length + switches.length > 5;
  const people = ['access', 'members', 'roles'].includes(section);

  const openItem = (item: AdminItem) => {
    if (item.path) return () => navigatePath(item.path!, navigate);
    const own = formsFor(item);
    if (own.length > 1 || itemLines(item.body).length > 1) return () => setPerson(item);
    return own.length ? () => setForm(own[0]) : undefined;
  };
  const adjusted = person ? itemLines(person.body) : [];
  return (
    <>
      <Page onRefresh={refresh}>
        {searchable ? (
          <SearchField
            testID="admin-search"
            value={search}
            placeholder={t('Find a setting or family member')}
            onChangeText={setSearch}
          />
        ) : null}
        {error && data ? <ErrorBanner message={error} retry={() => void refresh()} /> : null}
        {error && !data ? (
          <ErrorState message={error} onRetry={() => void refresh()} />
        ) : !data ? (
          <Skeleton rows={5} />
        ) : null}
        {adding.length ? (
          <ListGroup>
            {adding.map(entry => (
              <ListRow
                key={entry.action}
                testID={`admin-${entry.action}`}
                title={entry.title}
                leading={<Icon name="plus" color={c.primary} />}
                onPress={() => setForm(entry)}
              />
            ))}
          </ListGroup>
        ) : null}
        {settings.map(entry => (
          <View key={`${entry.action}-${entry.title}`} style={{ gap: space.sm }}>
            <SectionHeader
              title={entry.title}
              action={{
                label: t('Edit'),
                testID: `admin-${entry.action}`,
                onPress: () => setForm(entry),
              }}
            />
            <ListGroup>
              {entry.fields.map(field => (
                <ListRow
                  key={field.name}
                  title={field.label}
                  detail={preferenceLabel(field, entry.values[field.name])}
                />
              ))}
            </ListGroup>
          </View>
        ))}
        {shownSwitches.length ? (
          <ListGroup>
            {shownSwitches.map(entry => (
              <ListRow
                key={String(entry.values.key)}
                testID={`admin-feature-${entry.values.key}`}
                title={formTitle(entry)}
                detail={entry.values.enabled === true ? t('On') : t('Off')}
                onPress={() => setForm(entry)}
              />
            ))}
          </ListGroup>
        ) : null}
        {shownItems.length ? (
          <ListGroup>
            {shownItems.map(item => {
              const [first = [], ...more] = itemLines(item.body);
              const name = itemTitle(item);
              return section === 'overview' ? (
                <ListRow key={item.id} title={name} trailing={item.body} />
              ) : section === 'security' ? (
                <View key={item.id} style={{ padding: space.lg, gap: space.xs }}>
                  <AppText style={{ fontWeight: '600' }}>{name}</AppText>
                  <AppText role="secondary" tone="muted">
                    {first.join(' · ')}
                  </AppText>
                </View>
              ) : (
                <ListRow
                  key={item.id}
                  testID={`admin-item-${item.id}`}
                  title={name}
                  detail={[
                    ...first,
                    more.length
                      ? t('Permissions changed: {count}', { count: more.flat().length })
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  leading={people ? <Avatar name={name} /> : undefined}
                  onPress={openItem(item)}
                />
              );
            })}
          </ListGroup>
        ) : null}
        {data?.links.length ? (
          <ListGroup>
            {data.links.map(link => {
              const target = linkOf(link.path);
              return (
                <ListRow
                  key={link.path}
                  title={
                    // The security page has its own words for these links.
                    target && section === 'overview' ? t(target.title) : t(link.title)
                  }
                  leading={target ? <Icon name={target.icon} color={c.primary} /> : undefined}
                  onPress={() => navigatePath(link.path, navigate)}
                />
              );
            })}
          </ListGroup>
        ) : null}
        {searchable && words && !shownItems.length && !shownSwitches.length ? (
          <EmptyState
            icon="search"
            title={t('No matches')}
            body={t('Try a different name or keyword.')}
          />
        ) : null}
      </Page>
      {person ? (
        <BottomSheet title={person.title} onClose={() => setPerson(null)}>
          {adjusted.map((line, index) =>
            index ? (
              <View key={index} style={{ gap: space.xs }}>
                {line.map(part => (
                  <AppText key={part}>{part}</AppText>
                ))}
              </View>
            ) : (
              <AppText key={index} role="secondary" tone="muted">
                {line.join(' · ')}
              </AppText>
            ),
          )}
          <View style={{ marginHorizontal: -space.lg }}>
            {formsFor(person).map(entry => (
              <ListRow
                key={entry.action}
                testID={`admin-${entry.action}`}
                title={entry.title}
                onPress={() => {
                  setPerson(null);
                  setForm(entry);
                }}
              />
            ))}
          </View>
        </BottomSheet>
      ) : null}
      {form ? (
        <FormModal
          title={formTitle(form)}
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

/** A name stays as it is; a code becomes words. */
function itemTitle(item: AdminItem): string {
  const known = AUDIT[item.title];
  if (known) return t(known);
  if (SERVER_TEXT.has(item.title)) return t(item.title);
  // A code this version does not know: "games.session.pause".
  return /^[a-z]+(\.[a-z_]+)+$/.test(item.title) ? item.title.replaceAll(/[._]/g, ' ') : item.title;
}
