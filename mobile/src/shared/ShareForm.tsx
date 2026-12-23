import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAction } from '../client';
import {
  AppText,
  Button,
  FormFrame,
  IconButton,
  ListGroup,
  SwitchRow,
  TextField,
  useSnackbar,
} from '../components';
import { t } from '../i18n';
import { pickFiles, type ChosenFile } from '../native';
import { radius, space, usePalette } from '../theme';
import { notifyError } from '../ui';
import { DOCUMENT_MAX_BYTES, FILES_PER_BATCH, LINK_MAX_LENGTH, TITLE_MAX } from './common/config';
import { DEFAULT_SETTINGS, nobodyChosen, PostFields, toInput } from './PostFields';
import type { SharedDraft } from './types';
import { Cancelled, fileProblem, useUploads, type UploadStage } from './upload';

type Item = {
  key: number;
  /** What to try again with. */
  source: ChosenFile | string;
  title: string;
  state:
    | { stage: 'waiting' }
    | UploadStage
    | { stage: 'ready'; draft: SharedDraft; error?: string }
    /** `final` when trying the same file again can't help. */
    | { stage: 'failed'; error: string; final?: boolean };
};
/** So ten large files don't starve each other. */
const AT_ONCE = 3;
const nameOf = (item: Item) => (typeof item.source === 'string' ? item.source : item.source.name);
const messageOf = (problem: unknown) =>
  problem instanceof Error && problem.message
    ? problem.message
    : t('Something went wrong. Please try again.');

/** Sharing files (already chosen) or links, up to ten at a time. */
export function ShareForm({
  files,
  onShared,
  onClose,
}: {
  /** Null to share links instead. */
  files: ChosenFile[] | null;
  onShared: () => void;
  onClose: () => void;
}) {
  const action = useAction();
  const notify = useSnackbar();
  const { uploadFile, readLink, discard } = useUploads();
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [tell, setTell] = useState(true);
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const [posting, setPosting] = useState(false);
  const work = useRef({
    next: 0,
    running: 0,
    queue: [] as (() => Promise<void>)[],
    stops: new Map<number, AbortController>(),
  });

  const change = (key: number, patch: Partial<Item>) =>
    setItems(all => all.map(item => (item.key === key ? { ...item, ...patch } : item)));
  const pump = () => {
    const w = work.current;
    while (w.running < AT_ONCE && w.queue.length) {
      w.running++;
      void w.queue.shift()!().finally(() => {
        w.running--;
        pump();
      });
    }
  };
  const process = (key: number, source: ChosenFile | string) => {
    const stop = new AbortController();
    work.current.stops.set(key, stop);
    work.current.queue.push(async () => {
      if (stop.signal.aborted) return;
      try {
        if (typeof source === 'string') change(key, { state: { stage: 'checking' } });
        const draft =
          typeof source === 'string'
            ? await readLink(source, stop.signal)
            : await uploadFile(source, stop.signal, state => change(key, { state }));
        change(key, { state: { stage: 'ready', draft }, title: draft.title });
      } catch (problem) {
        if (!(problem instanceof Cancelled))
          change(key, { state: { stage: 'failed', error: messageOf(problem) } });
      }
    });
    pump();
  };
  const add = (sources: (ChosenFile | string)[]) => {
    const room = Math.max(0, FILES_PER_BATCH - items.length);
    setNote(
      sources.length > room
        ? t('You can share up to {count} items at a time.', { count: FILES_PER_BATCH })
        : '',
    );
    const added = sources.slice(0, room).map((source): Item => {
      const error = typeof source === 'string' ? null : fileProblem(source);
      return {
        key: work.current.next++,
        source,
        title: typeof source === 'string' ? source : source.name,
        state: error ? { stage: 'failed', error, final: true } : { stage: 'waiting' },
      };
    });
    setItems(all => [...all, ...added]);
    for (const item of added) if (item.state.stage === 'waiting') process(item.key, item.source);
  };
  // What was chosen before the form opened starts right away, once.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !files) return;
    started.current = true;
    add(files);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const drop = (item: Item) => {
    work.current.stops.get(item.key)?.abort();
    if (item.state.stage === 'ready') discard(item.state.draft.draftId);
  };
  const remove = (item: Item) => {
    drop(item);
    setItems(all => all.filter(other => other.key !== item.key));
  };
  const addLink = () => {
    const address = link.trim();
    if (!address) return;
    add([address]);
    setLink('');
  };
  const addFiles = async () => {
    try {
      const more = await pickFiles(true, DOCUMENT_MAX_BYTES);
      if (more.length) add(more);
    } catch (problem) {
      notifyError(problem);
    }
  };

  const ready = items.filter(item => item.state.stage === 'ready');
  const busy = items.some(item => ['waiting', 'uploading', 'checking'].includes(item.state.stage));
  const post = async () => {
    setPosting(true);
    let left = items.length;
    let shared = 0;
    for (const item of ready) {
      if (item.state.stage !== 'ready') continue;
      const { draft } = item.state;
      try {
        await action('shared-publish', undefined, undefined, {
          ...toInput(settings),
          notify: tell,
          draftId: draft.draftId,
          title: item.title,
        });
        left--;
        shared++;
        setItems(all => all.filter(other => other.key !== item.key));
      } catch (problem) {
        change(item.key, { state: { stage: 'ready', draft, error: messageOf(problem) } });
      }
    }
    setPosting(false);
    if (shared) {
      notify({
        message: shared === 1 ? t('Shared.') : t('{count} items shared.', { count: shared }),
      });
      onShared();
    }
    if (!left) onClose();
  };

  return (
    <FormFrame
      title={files ? t('Share files') : t('Share a link')}
      submit={ready.length > 1 ? t('Share {count} items', { count: ready.length }) : t('Share')}
      busy={posting}
      disabled={!ready.length || busy || ready.some(item => !item.title.trim()) || nobodyChosen(settings)}
      changed={!!items.length || !!link.trim()}
      onClose={() => {
        items.forEach(drop);
        onClose();
      }}
      onSave={() => void post()}
    >
      <View style={{ gap: space.md }}>
        {files ? null : (
          <>
            <TextField
              label={t('Link')}
              testID="shared-link-field"
              hint={t('Paste the address of a page or a YouTube video.')}
              placeholder="https://"
              keyboardType="url"
              autoCorrect={false}
              maxLength={LINK_MAX_LENGTH}
              value={link}
              onChangeText={setLink}
              onSubmitEditing={addLink}
              submitBehavior="submit"
            />
            <Button variant="tonal" testID="shared-link-add" disabled={!link.trim() || posting} onPress={addLink}>
              {t('Add')}
            </Button>
          </>
        )}
        {items.map(item => (
          <ItemCard
            key={item.key}
            item={item}
            disabled={posting}
            onTitle={title => change(item.key, { title })}
            onRemove={() => remove(item)}
            onRetry={() => {
              change(item.key, { state: { stage: 'waiting' } });
              process(item.key, item.source);
            }}
          />
        ))}
        {files ? (
          <>
            <Button
              variant="tonal"
              icon="plus"
              testID="shared-add-files"
              disabled={posting || items.length >= FILES_PER_BATCH}
              onPress={() => void addFiles()}
            >
              {t('Add files')}
            </Button>
            <AppText role="secondary" tone="muted">
              {t('PDF, Word, ODT, RTF, TXT and MD up to 10 MB. HTML, CSS and JS up to 2 MB.')}
            </AppText>
          </>
        ) : null}
        {note ? (
          <AppText role="secondary" tone="danger" accessibilityRole="alert">
            {note}
          </AppText>
        ) : null}
      </View>
      {items.length ? (
        <>
          {items.length > 1 ? (
            <AppText role="secondary" tone="muted">
              {t('The settings below apply to everything in this list.')}
            </AppText>
          ) : null}
          <PostFields value={settings} onChange={setSettings} hasFiles={!!files} />
          <ListGroup>
            <SwitchRow
              title={t('Notify the people who can see it')}
              value={tell}
              testID="shared-notify"
              onChange={setTell}
            />
          </ListGroup>
        </>
      ) : null}
    </FormFrame>
  );
}

function ItemCard({
  item,
  disabled,
  onTitle,
  onRemove,
  onRetry,
}: {
  item: Item;
  disabled: boolean;
  onTitle: (title: string) => void;
  onRemove: () => void;
  onRetry: () => void;
}) {
  const c = usePalette();
  const { state } = item;
  const name = nameOf(item);
  const error = state.stage === 'failed' || state.stage === 'ready' ? state.error : undefined;
  const duplicate = state.stage === 'ready' ? state.draft.duplicate : null;
  return (
    <View
      testID={`share-item-${item.key}`}
      style={{
        gap: space.sm,
        padding: space.md,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.surface,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <View style={{ flex: 1 }}>
          {state.stage === 'ready' ? (
            <TextField
              accessibilityLabel={t('Title of {name}', { name })}
              testID={`share-title-${item.key}`}
              error={item.title.trim() ? undefined : t('Please enter a title.')}
              maxLength={TITLE_MAX}
              editable={!disabled}
              value={item.title}
              onChangeText={onTitle}
            />
          ) : (
            <AppText numberOfLines={1} style={{ fontWeight: '600' }}>
              {name}
            </AppText>
          )}
        </View>
        <IconButton
          icon="close"
          label={t('Remove {name}', { name })}
          testID={`share-remove-${item.key}`}
          disabled={disabled}
          onPress={onRemove}
        />
      </View>
      {state.stage === 'uploading' ? (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t('Uploading {name}', { name })}
          accessibilityValue={{ min: 0, max: 100, now: state.percent }}
          style={{ height: 6, borderRadius: radius.full, overflow: 'hidden', backgroundColor: c.subtle }}
        >
          <View style={{ height: '100%', width: `${state.percent}%`, backgroundColor: c.primary }} />
        </View>
      ) : null}
      {state.stage === 'waiting' || state.stage === 'checking' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <ActivityIndicator size="small" color={c.primary} />
          <AppText role="secondary" tone="muted">
            {state.stage === 'waiting'
              ? t('Waiting…')
              : typeof item.source === 'string'
              ? t('Reading the page…')
              : t('Checking the file…')}
          </AppText>
        </View>
      ) : null}
      {error ? (
        <AppText role="secondary" tone="danger" accessibilityRole="alert">
          {error}
        </AppText>
      ) : null}
      {state.stage === 'failed' && !state.final ? (
        <Button variant="tonal" testID={`share-retry-${item.key}`} disabled={disabled} onPress={onRetry}>
          {t('Try again')}
        </Button>
      ) : null}
      {duplicate ? (
        <AppText role="secondary" tone="muted">
          {`${t('This was already shared:')} ${duplicate.title}`}
        </AppText>
      ) : null}
    </View>
  );
}
