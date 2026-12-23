import React from 'react';
import { View } from 'react-native';
import { useResource } from '../client';
import { AppText, ListGroup, ListRow, SwitchRow, TextField } from '../components';
import { t } from '../i18n';
import { space } from '../theme';
import { Choice, ErrorBanner } from '../ui';
import { DESCRIPTION_MAX, TAGS_MAX } from './common/config';
import { categoryChoices } from './labels';
import type { SharedCategory, SharedPerson } from './types';

export type PostSettings = {
  description: string;
  category: SharedCategory;
  /** As typed: separated by commas. */
  tags: string;
  audience: 'FAMILY' | 'MEMBERS';
  memberIds: string[];
  allowDownload: boolean;
};
export const DEFAULT_SETTINGS: PostSettings = {
  description: '',
  category: 'OTHER',
  tags: '',
  audience: 'FAMILY',
  memberIds: [],
  allowDownload: true,
};
/** What the server takes. */
export const toInput = (settings: PostSettings) => ({ ...settings, tags: settings.tags.split(',') });
export const nobodyChosen = (settings: PostSettings) =>
  settings.audience === 'MEMBERS' && !settings.memberIds.length;

export function PostFields({
  value,
  onChange,
  hasFiles,
}: {
  value: PostSettings;
  onChange: (value: PostSettings) => void;
  hasFiles: boolean;
}) {
  const { data, error, refresh } = useResource<{ items: SharedPerson[] }>('shared/people');
  const people = data?.items ?? [];
  const set = (patch: Partial<PostSettings>) => onChange({ ...value, ...patch });
  return (
    <>
      <View style={{ gap: space.lg }}>
        <TextField
          label={t('Description')}
          testID="shared-description"
          value={value.description}
          maxLength={DESCRIPTION_MAX}
          multiline
          onChangeText={description => set({ description })}
        />
        <Choice
          label={t('Category')}
          value={value.category}
          options={categoryChoices()}
          testID="shared-field-category"
          onChange={category => set({ category: category as SharedCategory })}
        />
        <TextField
          label={t('Tags')}
          testID="shared-tags"
          hint={t('Up to {count}, separated by commas', { count: TAGS_MAX })}
          value={value.tags}
          autoCapitalize="none"
          onChangeText={tags => set({ tags })}
        />
      </View>
      <View style={{ gap: space.sm }}>
        <AppText role="heading" accessibilityRole="header">
          {t('Who can see it')}
        </AppText>
        <ListGroup>
          <ListRow
            title={t('The whole family')}
            selected={value.audience === 'FAMILY'}
            testID="audience-family"
            onPress={() => set({ audience: 'FAMILY' })}
          />
          <ListRow
            title={t('Only people I choose')}
            selected={value.audience === 'MEMBERS'}
            disabled={!people.length}
            testID="audience-members"
            onPress={() => set({ audience: 'MEMBERS' })}
          />
        </ListGroup>
        {error && !data ? <ErrorBanner message={error} retry={() => void refresh()} /> : null}
        {value.audience === 'MEMBERS' ? (
          <>
            <ListGroup>
              {people.map(person => (
                <SwitchRow
                  key={person.id}
                  title={person.name}
                  testID={`person-${person.id}`}
                  value={value.memberIds.includes(person.id)}
                  onChange={on =>
                    set({
                      memberIds: on
                        ? [...value.memberIds, person.id]
                        : value.memberIds.filter(id => id !== person.id),
                    })
                  }
                />
              ))}
            </ListGroup>
            <AppText role="secondary" tone="muted">
              {t('Nobody else will see it, not even the Family Chief.')}
            </AppText>
          </>
        ) : null}
      </View>
      {hasFiles ? (
        <ListGroup>
          <SwitchRow
            title={t('Allow download')}
            detail={t(
              "When off, the button is hidden and others can't open Word, ODT or RTF files. Anyone who can preview a file can still copy it.",
            )}
            value={value.allowDownload}
            testID="allow-download"
            onChange={allowDownload => set({ allowDownload })}
          />
        </ListGroup>
      ) : null}
    </>
  );
}
