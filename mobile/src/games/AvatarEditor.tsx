import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import {
  AVATAR_CATEGORIES,
  AVATAR_FIELDS,
  DEFAULT_AVATAR,
  FIELD_LABELS,
  randomAvatar,
  sameAvatar,
  withChoice,
  type AvatarConfig,
  type AvatarField,
  type AvatarView,
} from '../avatar';
import { AppText } from '../components';
import { t } from '../i18n';
import { Button, Icon, Toggle, radius, usePalette } from '../ui';
import { space, TARGET } from '../theme';
import { QuizAvatar } from './QuizAvatar';
import { useLayout, usePlay } from './theme';

const COLOR_FIELDS: readonly AvatarField[] = ['skin', 'hairColor', 'topColor'];
const FULL_FIELDS: readonly AvatarField[] = ['body', 'top'];
const HISTORY_LIMIT = 20;

/**
 * The Quizora character builder for phones and tablets: a live preview,
 * category chips, option tiles drawn with the character itself, Randomize
 * and Undo. Every choice goes through `withChoice`, so the character is
 * always a valid combination (the server checks again).
 */
export function AvatarEditor({
  initial,
  submitLabel,
  busy,
  allowSave,
  defaultSave = true,
  note,
  onSubmit,
  onCancel,
}: {
  initial: AvatarConfig | null;
  submitLabel: string;
  busy?: boolean;
  allowSave: boolean;
  defaultSave?: boolean;
  note?: string;
  onSubmit: (avatar: AvatarConfig, save: boolean) => void;
  onCancel?: () => void;
}) {
  const c = usePalette();
  const play = usePlay();
  const { wide, width } = useLayout();
  const [avatar, setAvatar] = useState<AvatarConfig>(initial ?? DEFAULT_AVATAR);
  const [history, setHistory] = useState<AvatarConfig[]>([]);
  const [category, setCategory] = useState<string>(AVATAR_CATEGORIES[0].id);
  const [view, setView] = useState<AvatarView>('front');
  const [save, setSave] = useState(allowSave && defaultSave);

  const change = (next: AvatarConfig) => {
    if (sameAvatar(next, avatar)) return;
    setHistory(h => [...h.slice(-(HISTORY_LIMIT - 1)), avatar]);
    setAvatar(next);
  };
  const undo = () => {
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory(h => h.slice(0, -1));
    setAvatar(previous);
  };
  const fields =
    AVATAR_CATEGORIES.find(entry => entry.id === category)?.fields ?? [];
  // Tiles fill the options column: 3 on a phone, more on wider screens.
  const columnWidth = wide ? width * 0.58 - 48 : width - 64;
  const perRow = Math.max(3, Math.min(6, Math.floor(columnWidth / 96)));
  const tile = Math.floor((columnWidth - (perRow - 1) * 8) / perRow);

  const preview = (
    <View style={{ alignItems: 'center', gap: space.md }}>
      <View
        style={{
          backgroundColor: play.tealSoft,
          borderRadius: 28,
          paddingTop: space.lg,
          paddingBottom: space.sm,
          paddingHorizontal: space.xl,
          alignItems: 'center',
        }}
      >
        <QuizAvatar
          avatar={avatar}
          variant="full"
          view={view}
          size={wide ? 200 : 150}
          label={t('Your character')}
        />
      </View>
      <View
        style={{
          flexDirection: 'row',
          gap: space.sm,
          flexWrap: 'wrap',
          justifyContent: 'center',
        }}
      >
        <SmallButton
          label={view === 'front' ? t('Side view') : t('Front view')}
          testID="avatar-turn"
          onPress={() => setView(view === 'front' ? 'turned' : 'front')}
        />
        <SmallButton label={t('Randomize')} onPress={() => change(randomAvatar())} />
        <SmallButton label={t('Undo')} onPress={undo} disabled={!history.length} />
        <SmallButton
          label={t('Reset')}
          onPress={() => change(initial ?? DEFAULT_AVATAR)}
        />
      </View>
      {note ? (
        <AppText role="secondary" tone="muted" style={{ textAlign: 'center' }}>
          {note}
        </AppText>
      ) : null}
    </View>
  );

  const options = (
    <View style={{ gap: space.lg }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 6 }}
        accessibilityRole="tablist"
      >
        {AVATAR_CATEGORIES.map(entry => {
          const selected = entry.id === category;
          return (
            <Pressable
              key={entry.id}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              testID={`avatar-tab-${entry.id}`}
              onPress={() => setCategory(entry.id)}
              style={{
                minHeight: TARGET,
                paddingHorizontal: space.md,
                justifyContent: 'center',
                borderRadius: radius.full,
                borderWidth: 1,
                borderColor: selected ? play.teal : c.line,
                backgroundColor: selected ? play.teal : c.surface,
              }}
            >
              <AppText role="secondary"
                style={{
                  color: selected ? play.onAccent : c.text,
                  fontWeight: '500',
                }}
              >
                {t(entry.label)}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>
      {fields.map(field => (
        <View key={field} style={{ gap: space.sm }}>
          <AppText role="secondary" style={{ color: c.muted, fontWeight: '600' }}>
            {t(FIELD_LABELS[field])}
          </AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {AVATAR_FIELDS[field].map(option => {
              const selected = avatar[field] === option.id;
              const choose = () => change(withChoice(avatar, field, option.id));
              if (COLOR_FIELDS.includes(field)) {
                const hex = (option as { hex?: string }).hex;
                return (
                  <Pressable
                    key={option.id}
                    accessibilityRole="button"
                    accessibilityLabel={t(option.label)}
                    accessibilityState={{ selected }}
                    onPress={choose}
                    style={{
                      width: TARGET,
                      height: TARGET,
                      borderRadius: radius.full,
                      backgroundColor: hex,
                      borderWidth: selected ? 3 : 1,
                      borderColor: selected ? c.text : c.line,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {selected ? <Icon name="check" color="#ffffff" /> : null}
                  </Pressable>
                );
              }
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityLabel={t(option.label)}
                  accessibilityState={{ selected }}
                  onPress={choose}
                  style={{
                    width: tile,
                    alignItems: 'center',
                    gap: space.xs,
                    paddingTop: 6,
                    paddingBottom: space.sm,
                    borderRadius: 16,
                    borderWidth: 2,
                    borderColor: selected ? play.teal : 'transparent',
                    backgroundColor: selected ? play.tealSoft : c.subtle,
                  }}
                >
                  {FULL_FIELDS.includes(field) ? (
                    <QuizAvatar
                      avatar={withChoice(avatar, field, option.id)}
                      variant="full"
                      size={Math.min(64, tile * 0.6)}
                    />
                  ) : (
                    <QuizAvatar
                      avatar={withChoice(avatar, field, option.id)}
                      size={Math.min(72, tile - 16)}
                    />
                  )}
                  <AppText role="caption"
                    numberOfLines={2}
                    style={{ color: c.text, textAlign: 'center' }}
                  >
                    {t(option.label)}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      <View
        style={{
          gap: space.sm,
          borderTopWidth: 1,
          borderTopColor: c.line,
          paddingTop: space.md,
        }}
      >
        {allowSave ? (
          <Toggle
            label={t('Save as my avatar for future games')}
            value={save}
            onChange={setSave}
          />
        ) : null}
        <Button
          disabled={busy}
          testID="avatar-submit"
          onPress={() => onSubmit(avatar, allowSave && save)}
          style={{ backgroundColor: play.coral }}
        >
          {submitLabel}
        </Button>
        {onCancel ? (
          <Button quiet onPress={onCancel}>
            {t('Cancel')}
          </Button>
        ) : null}
      </View>
    </View>
  );

  return wide ? (
    <View style={{ flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' }}>
      <View style={{ width: '38%' }}>{preview}</View>
      <View style={{ flex: 1 }}>{options}</View>
    </View>
  ) : (
    <View style={{ gap: space.lg }}>
      {preview}
      {options}
    </View>
  );
}

function SmallButton({
  label,
  onPress,
  disabled,
  testID,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  const c = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: TARGET,
        paddingHorizontal: space.md,
        justifyContent: 'center',
        borderRadius: radius.control,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.surface,
        opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
      })}
    >
      <AppText role="secondary" style={{ color: c.text, fontWeight: '500' }}>
        {label}
      </AppText>
    </Pressable>
  );
}
