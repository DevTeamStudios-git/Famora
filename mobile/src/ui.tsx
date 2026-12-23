import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
  type ViewStyle,
  type TextStyle,
  type StyleProp,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Field, PickedFile, Values } from './types';
import { initialValues, validateFields } from './model';
import { pickDateTime, pickFile } from './native';
import { Icon } from './icons';
import { getLocale, t } from './i18n';
import { optionLabel } from './labels';
import { AppText, BottomSheet, Button as BaseButton, ListRow, TextField } from './components';
import { radius, space, TARGET, usePalette } from './theme';

/*
 * What the screens import today. The theme lives in `theme/` and the shared
 * controls in `components/`; a screen that is remastered imports from there
 * directly, and what only this file still holds goes away with the last one.
 */
export { Icon, type IconName } from './icons';
export { AppTheme, radius, usePalette } from './theme';
export { Avatar, EmptyState as Empty, IconButton, TextField as Input } from './components';

export function Label({
  children,
  muted = false,
  large = false,
  heading = false,
  style,
}: {
  children: React.ReactNode;
  muted?: boolean;
  large?: boolean;
  heading?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <AppText
      role={large ? 'title' : heading ? 'heading' : 'body'}
      tone={muted ? 'muted' : 'text'}
      style={style}
    >
      {children}
    </AppText>
  );
}
export function Button({
  secondary = false,
  quiet = false,
  danger = false,
  ...rest
}: {
  children: React.ReactNode;
  onPress: () => void;
  secondary?: boolean;
  quiet?: boolean;
  danger?: boolean;
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const variant = quiet
    ? danger
      ? 'destructiveText'
      : 'text'
    : secondary
    ? 'tonal'
    : danger
    ? 'destructive'
    : 'primary';
  return <BaseButton {...rest} variant={variant} />;
}

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const c = usePalette();
  return (
    <View
      style={[
        {
          backgroundColor: c.surface,
          borderRadius: radius.card,
          paddingHorizontal: space.lg,
          paddingVertical: c.compact ? space.md : space.lg,
          gap: space.md,
          borderWidth: 1,
          borderColor: c.line,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
export function ErrorBanner({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  const c = usePalette();
  if (!message) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{
        backgroundColor: c.surface,
        borderColor: c.danger,
        borderWidth: 1,
        padding: 16,
        borderRadius: radius.card,
        gap: 8,
      }}
    >
      <AppText tone="danger">{message}</AppText>
      {retry ? (
        <Button secondary onPress={retry}>
          {t('Try again')}
        </Button>
      ) : null}
    </View>
  );
}
export function Busy({ text = t('Loading your family…') }: { text?: string }) {
  const c = usePalette();
  return (
    <View style={{ padding: 34, gap: 16, alignItems: 'center' }}>
      <ActivityIndicator color={c.primary} />
      <Label muted>{text}</Label>
    </View>
  );
}
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const c = usePalette();
  return (
    <Modal
      animationType={c.reducedMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: c.surface }}>
        <View
          style={[
            styles.row,
            {
              paddingLeft: space.lg,
              paddingRight: space.xs,
              paddingVertical: space.xs,
              borderBottomWidth: 1,
              borderBottomColor: c.line,
            },
          ]}
        >
          <AppText role="heading" accessibilityRole="header" style={{ flex: 1 }}>
            {title}
          </AppText>
          <Button quiet onPress={onClose}>
            {t('Close')}
          </Button>
        </View>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
export function Row({
  title,
  body,
  onPress,
  trailing,
  testID,
}: {
  title: string;
  body?: string;
  onPress?: () => void;
  trailing?: React.ReactNode;
  testID?: string;
}) {
  const c = usePalette();
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? title : undefined}
      onPress={onPress}
      style={({ pressed }) => ({
        paddingVertical: c.compact ? space.xs : space.md,
        minHeight: TARGET,
        paddingHorizontal: space.xs,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        opacity: pressed ? 0.65 : 1,
        borderBottomWidth: 1,
        borderBottomColor: c.line,
      })}
    >
      <View style={{ flex: 1 }}>
        <Label>{title}</Label>
        {body ? (
          <AppText role="secondary" tone="muted">
            {body}
          </AppText>
        ) : null}
      </View>
      {typeof trailing === 'string' ? (
        <Label muted>{trailing}</Label>
      ) : trailing ? (
        trailing
      ) : onPress ? (
        <Icon name="chevron-right" color={c.muted} size={18} />
      ) : null}
    </Pressable>
  );
}
export function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const c = usePalette();
  return (
    <View style={{ gap: 6 }}>
      <AppText role="secondary">{label}</AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${
          options.find(x => x.value === value)?.label || t('Choose')
        }`}
        onPress={() => setOpen(true)}
        style={{
          backgroundColor: c.input,
          borderRadius: radius.control,
          paddingHorizontal: space.md,
          minHeight: TARGET,
          alignItems: 'center',
          gap: space.sm,
          borderWidth: 1,
          borderColor: c.inputLine,
          flexDirection: 'row',
          justifyContent: 'space-between',
        }}
      >
        <Label style={{ flex: 1 }}>{options.find(x => x.value === value)?.label || t('Choose')}</Label>
        <Icon name="chevron-down" color={c.muted} />
      </Pressable>
      {open ? (
        <BottomSheet title={label} closeLabel={t('Cancel')} onClose={() => setOpen(false)}>
          <View style={{ marginHorizontal: -space.lg }}>
            {options.map(option => (
              <ListRow
                key={option.value}
                title={option.label}
                selected={value === option.value}
                onPress={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              />
            ))}
          </View>
        </BottomSheet>
      ) : null}
    </View>
  );
}
export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const c = usePalette();
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 12,
        alignItems: 'center',
        minHeight: TARGET,
      }}
    >
      <View style={{ flex: 1 }}>
        <Label>{label}</Label>
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: c.primary, false: c.line }}
        thumbColor={value ? c.onPrimary : c.muted}
      />
    </View>
  );
}
export function FormModal({
  title,
  fields,
  values = {},
  initialFiles = {},
  members = [],
  editing = false,
  submit = t('Save'),
  onClose,
  onSave,
}: {
  title: string;
  fields: Field[];
  values?: Values;
  initialFiles?: Record<string, PickedFile>;
  members?: { id: string; name: string }[];
  editing?: boolean;
  submit?: string;
  onClose: () => void;
  onSave: (values: Values, files: Record<string, PickedFile>) => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => ({
    ...values,
    ...initialValues(fields, values),
  }));
  const [files, setFiles] = useState<Record<string, PickedFile>>(initialFiles);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const c = usePalette();
  const change = (name: string, value: string | boolean) =>
    setDraft(current => ({ ...current, [name]: value }));
  const save = async () => {
    const invalid = validateFields(fields, draft, files, editing);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSave(draft, files);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t('Could not save.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      animationType={c.reducedMotion ? 'none' : 'slide'}
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: c.surface }}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior="padding"
        >
          <View
            style={{
              paddingLeft: space.xs,
              paddingRight: space.lg,
              paddingVertical: space.xs,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              borderBottomWidth: 1,
              borderBottomColor: c.line,
            }}
          >
            <Button quiet onPress={onClose} disabled={busy}>
              {t('Cancel')}
            </Button>
            <AppText role="heading" accessibilityRole="header" style={{ flex: 1 }}>
              {title}
            </AppText>
            <Button
              testID="form-save"
              onPress={() => {
                void save();
              }}
              disabled={busy}
            >
              {busy ? t('Saving…') : submit}
            </Button>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: space.xxl }}
          >
            <ErrorBanner message={error} />
            {fields.map(field => {
              const value = draft[field.name];
              const choices =
                field.choices ||
                (field.name === 'assigneeId'
                  ? [
                      { value: '', label: t('Unassigned') },
                      ...members.map(m => ({ value: m.id, label: m.name })),
                    ]
                  : field.options?.map(option => ({
                      value: option,
                      label: optionLabel(option),
                    })));
              if (field.type === 'checkbox')
                return (
                  <Toggle
                    key={field.name}
                    label={field.label}
                    value={value === true}
                    onChange={next => change(field.name, next)}
                  />
                );
              if (choices && field.multiple)
                return (
                  <View key={field.name} style={{ gap: 6 }}>
                    <AppText role="secondary">{field.label}</AppText>
                    {choices.map(option => (
                      <Toggle
                        key={option.value}
                        label={option.label}
                        value={String(value || '')
                          .split(',')
                          .includes(option.value)}
                        onChange={checked =>
                          change(
                            field.name,
                            [
                              ...String(value || '')
                                .split(',')
                                .filter(item => item && item !== option.value),
                              ...(checked ? [option.value] : []),
                            ].join(','),
                          )
                        }
                      />
                    ))}
                  </View>
                );
              if (choices)
                return (
                  <Choice
                    key={field.name}
                    label={field.label}
                    value={String(value ?? '')}
                    options={choices}
                    onChange={next => change(field.name, next)}
                  />
                );
              if (field.type === 'file')
                return (
                  <View key={field.name} style={{ gap: 8 }}>
                    <AppText role="secondary">{field.label}</AppText>
                    <Button
                      secondary
                      onPress={() => {
                        void pickFile()
                          .then(file => {
                            if (file)
                              setFiles(current => ({
                                ...current,
                                [field.name]: file,
                              }));
                          })
                          .catch(problem => setError(problem.message));
                      }}
                    >
                      {files[field.name]?.name || t('Choose file')}
                    </Button>
                    {editing ? (
                      <Label muted>{t('Leave empty to keep the current file.')}</Label>
                    ) : null}
                  </View>
                );
              if (field.type === 'date' || field.type === 'datetime-local')
                return (
                  <View key={field.name} style={{ gap: 6 }}>
                    <AppText role="secondary">{field.label}</AppText>
                    <Button
                      secondary
                      onPress={() => {
                        void pickDateTime(
                          String(value || new Date().toISOString()),
                          field.type === 'date',
                        )
                          .then(date => {
                            if (date)
                              change(
                                field.name,
                                field.type === 'date'
                                  ? date.slice(0, 10)
                                  : date,
                              );
                          })
                          .catch(problem => setError(problem.message));
                      }}
                    >
                      {value
                        ? new Date(String(value)).toLocaleString(
                            getLocale(),
                            field.type === 'date'
                              ? {
                                  year: 'numeric',
                                  month: 'short',
                                  day: 'numeric',
                                }
                              : undefined,
                          )
                        : t('Choose date')}
                    </Button>
                    {value && !field.required ? (
                      <Button quiet onPress={() => change(field.name, '')}>
                        {t('Clear date')}
                      </Button>
                    ) : null}
                  </View>
                );
              return (
                <TextField
                  key={field.name}
                  testID={`field-${field.name}`}
                  label={`${field.label}${field.required ? ' *' : ''}`}
                  value={String(value ?? '')}
                  onChangeText={next => change(field.name, next)}
                  multiline={field.type === 'textarea'}
                  keyboardType={
                    field.type === 'number'
                      ? 'numeric'
                      : field.type === 'email'
                      ? 'email-address'
                      : field.type === 'url'
                      ? 'url'
                      : 'default'
                  }
                />
              );
            })}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
export function confirmDelete(
  title: string,
  operation: () => Promise<void>,
  question = t('Delete {title}?', { title }),
) {
  Alert.alert(
    question,
    t('This will remove the item from your family workspace.'),
    [
      { text: t('Cancel'), style: 'cancel' },
      {
        text: t('Delete'),
        style: 'destructive',
        onPress: () => {
          void operation().catch(problem =>
            Alert.alert(t('Could not delete'), problem.message),
          );
        },
      },
    ],
  );
}
export function notifyError(problem: unknown) {
  Alert.alert(
    t('Could not complete action'),
    problem instanceof Error ? problem.message : t('Please try again.'),
  );
}
export const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
/** The Famora logo: the "F" leaf with the family inside, on its dark tile. */
export function FamoraMark({ size = 32 }: { size?: number }) {
  return (
    <Image
      source={require('./assets/famora-logo.png')}
      style={{ width: size, height: size }}
      accessibilityIgnoresInvertColors
    />
  );
}
