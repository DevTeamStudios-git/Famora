import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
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
import { fieldErrors, initialValues } from './model';
import { pickDateTime, pickFile } from './native';
import { Icon } from './icons';
import { getLocale, t } from './i18n';
import { optionLabel } from './labels';
import {
  AppText,
  BottomSheet,
  Button as BaseButton,
  FieldNote,
  FormFrame,
  ListRow,
  PickerField,
  SearchField,
  TextField,
} from './components';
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
export function ErrorBanner({ message, retry }: { message: string; retry?: () => void }) {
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
    <Modal animationType={c.reducedMotion ? 'none' : 'slide'} onRequestClose={onClose}>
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
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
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
  error,
  testID,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  error?: string;
  testID?: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PickerField
        label={label}
        value={options.find(option => option.value === value)?.label}
        error={error}
        testID={testID}
        onPress={() => setOpen(true)}
      />
      {open ? (
        <ChoiceSheet
          title={label}
          value={value}
          options={options}
          onClose={() => setOpen(false)}
          onChange={onChange}
        />
      ) : null}
    </>
  );
}
/** One choice out of several; picking one closes the sheet. */
export function ChoiceSheet({
  title,
  value,
  options,
  onChange,
  onClose,
}: {
  title: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const words = search.trim().toLowerCase();
  return (
    <BottomSheet title={title} closeLabel={t('Cancel')} onClose={onClose}>
      {options.length > 12 ? <SearchField value={search} onChangeText={setSearch} /> : null}
      <View style={{ marginHorizontal: -space.lg }}>
        {options
          .filter(option => option.label.toLowerCase().includes(words))
          .map(option => (
            <ListRow
              key={option.value}
              title={option.label}
              selected={value === option.value}
              onPress={() => {
                onClose();
                onChange(option.value);
              }}
            />
          ))}
      </View>
    </BottomSheet>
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
  unsaved = false,
  submit,
  onClose,
  onSave,
}: {
  title: string;
  fields: Field[];
  values?: Values;
  initialFiles?: Record<string, PickedFile>;
  members?: { id: string; name: string }[];
  editing?: boolean;
  /** The values come from a save that failed: closing would lose them. */
  unsaved?: boolean;
  submit?: string;
  onClose: () => void;
  onSave: (values: Values, files: Record<string, PickedFile>) => Promise<void>;
}) {
  const [initial] = useState(() => ({
    ...values,
    ...initialValues(fields, values),
  }));
  const [draft, setDraft] = useState<Values>(initial);
  const [files, setFiles] = useState<Record<string, PickedFile>>(initialFiles);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const c = usePalette();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  /** Where each field starts, to bring the first wrong one into view. */
  const tops = useRef<Record<string, number>>({});
  const settle = (name: string) => setErrors(current => ({ ...current, [name]: '' }));
  const change = (name: string, value: string | boolean) => {
    setDraft(current => ({ ...current, [name]: value }));
    settle(name);
  };
  const failed = (problem: unknown) =>
    setError(problem instanceof Error ? problem.message : t('Could not save.'));
  const save = async () => {
    const found = fieldErrors(fields, draft, files, editing);
    setErrors(found);
    setError('');
    const first = fields.find(field => found[field.name]);
    if (first) {
      scroll.current?.scrollTo({
        y: Math.max(0, (tops.current[first.name] ?? 0) - space.lg),
        animated: !c.reducedMotion,
      });
      return;
    }
    setBusy(true);
    try {
      await onSave(draft, files);
    } catch (problem) {
      failed(problem);
    } finally {
      setBusy(false);
    }
  };
  const control = (field: Field) => {
    const value = draft[field.name];
    // The web takes 10 MB and says so in the label; the app stops at 4 MB.
    const name =
      field.type === 'file' ? field.label.replace(/\s*\([^)]*\b10\s?M[Bo]\)$/, '') : field.label;
    const label = `${name}${field.required ? ' *' : ''}`;
    const common = {
      label,
      error: errors[field.name],
      testID: `field-${field.name}`,
    };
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
          label={field.label}
          value={value === true}
          onChange={next => change(field.name, next)}
        />
      );
    if (choices && field.multiple) {
      const chosen = String(value || '')
        .split(',')
        .filter(Boolean);
      return (
        <View style={{ gap: space.xs }}>
          <AppText role="secondary">{label}</AppText>
          {choices.map(option => (
            <Toggle
              key={option.value}
              label={option.label}
              value={chosen.includes(option.value)}
              onChange={checked =>
                change(
                  field.name,
                  [
                    ...chosen.filter(item => item !== option.value),
                    ...(checked ? [option.value] : []),
                  ].join(','),
                )
              }
            />
          ))}
          <FieldNote error={errors[field.name]} />
        </View>
      );
    }
    if (choices)
      return (
        <Choice
          {...common}
          value={String(value ?? '')}
          options={choices}
          onChange={next => change(field.name, next)}
        />
      );
    if (field.type === 'file')
      return (
        <PickerField
          {...common}
          icon="attach"
          value={files[field.name]?.name}
          placeholder={t('Choose file')}
          hint={
            editing
              ? `${t('Leave empty to keep the current file.')} ${t('Up to 4 MB.')}`
              : t('Up to 4 MB.')
          }
          onPress={() => {
            void pickFile()
              .then(file => {
                if (!file) return;
                setFiles(current => ({ ...current, [field.name]: file }));
                settle(field.name);
              })
              .catch(failed);
          }}
        />
      );
    if (field.type === 'date' || field.type === 'datetime-local') {
      const dateOnly = field.type === 'date';
      return (
        <PickerField
          {...common}
          icon="calendar"
          placeholder={t('Choose date')}
          value={
            value
              ? // A day without an hour is stored in UTC and must stay that day.
                new Date(String(value)).toLocaleString(getLocale(), {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                  ...(dateOnly ? { timeZone: 'UTC' } : { hour: 'numeric', minute: '2-digit' }),
                })
              : undefined
          }
          onPress={() => {
            void pickDateTime(
              // Noon keeps the calendar on the same day in every time zone.
              value
                ? dateOnly
                  ? `${String(value).slice(0, 10)}T12:00:00.000Z`
                  : String(value)
                : new Date().toISOString(),
              dateOnly,
            )
              .then(date => {
                if (date) change(field.name, dateOnly ? date.slice(0, 10) : date);
              })
              .catch(failed);
          }}
        >
          {value && !field.required ? (
            <Button
              quiet
              style={{ alignSelf: 'flex-start', paddingHorizontal: space.xs }}
              onPress={() => change(field.name, '')}
            >
              {t('Clear date')}
            </Button>
          ) : null}
        </PickerField>
      );
    }
    return (
      <TextField
        {...common}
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
  };
  return (
    <FormFrame
      title={title}
      submit={submit}
      busy={busy}
      changed={
        unsaved ||
        (files !== initialFiles && Object.keys(files).length > 0) ||
        fields.some(field => draft[field.name] !== initial[field.name])
      }
      banner={error ? <ErrorBanner message={error} /> : null}
      scroll={scroll}
      onClose={onClose}
      onSave={() => {
        void save();
      }}
    >
      {fields.map(field => (
        <View
          key={field.name}
          onLayout={event => {
            tops.current[field.name] = event.nativeEvent.layout.y;
          }}
        >
          {control(field)}
        </View>
      ))}
    </FormFrame>
  );
}
export function confirmDelete(
  title: string,
  operation: () => Promise<void>,
  question = t('Delete {title}?', { title }),
) {
  Alert.alert(question, t('This will remove the item from your family workspace.'), [
    { text: t('Cancel'), style: 'cancel' },
    {
      text: t('Delete'),
      style: 'destructive',
      onPress: () => {
        void operation().catch(problem => Alert.alert(t('Could not delete'), problem.message));
      },
    },
  ]);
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
