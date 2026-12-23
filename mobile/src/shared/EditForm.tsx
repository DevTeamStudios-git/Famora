import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useAction } from '../client';
import { AppText, Button, FormFrame, TextField, useSnackbar } from '../components';
import { t } from '../i18n';
import { pickFiles } from '../native';
import { space } from '../theme';
import { ErrorBanner } from '../ui';
import { DOCUMENT_MAX_BYTES, KEEP_DAYS, TITLE_MAX } from './common/config';
import { nobodyChosen, PostFields, toInput, type PostSettings } from './PostFields';
import type { SharedDetail } from './types';
import { Cancelled, fileProblem, useUploads, type UploadStage } from './upload';

const messageOf = (problem: unknown) =>
  problem instanceof Error ? problem.message : t('Something went wrong. Please try again.');

export function EditForm({
  post,
  onChanged,
  onClose,
}: {
  post: SharedDetail;
  onChanged: () => void;
  onClose: () => void;
}) {
  const action = useAction();
  const notify = useSnackbar();
  const [before] = useState(() => ({
    title: post.title,
    settings: {
      description: post.description ?? '',
      category: post.category,
      tags: post.tags.join(', '),
      audience: post.restricted ? 'MEMBERS' : 'FAMILY',
      memberIds: post.audience?.map(person => person.id) ?? [],
      allowDownload: post.allowDownload,
    } as PostSettings,
  }));
  const [title, setTitle] = useState(before.title);
  const [settings, setSettings] = useState(before.settings);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await action('shared-update', post.id, undefined, { ...toInput(settings), title });
      notify({ message: t('Changes saved.') });
      onChanged();
      onClose();
    } catch (problem) {
      setError(messageOf(problem));
      setBusy(false);
    }
  };
  return (
    <FormFrame
      title={t('Edit post')}
      busy={busy}
      disabled={!title.trim() || nobodyChosen(settings) || replacing}
      changed={title !== before.title || JSON.stringify(settings) !== JSON.stringify(before.settings)}
      banner={error ? <ErrorBanner message={error} /> : undefined}
      onClose={onClose}
      onSave={() => void save()}
    >
      <TextField
        label={t('Title')}
        testID="shared-title"
        maxLength={TITLE_MAX}
        value={title}
        error={title.trim() ? undefined : t('Please enter a title.')}
        onChangeText={setTitle}
      />
      <PostFields value={settings} onChange={setSettings} hasFiles={post.file !== null} />
      {post.file ? <ReplaceFile post={post} onBusy={setReplacing} onChanged={onChanged} /> : null}
    </FormFrame>
  );
}

function ReplaceFile({
  post,
  onBusy,
  onChanged,
}: {
  post: SharedDetail;
  onBusy: (busy: boolean) => void;
  onChanged: () => void;
}) {
  const action = useAction();
  const { uploadFile, discard } = useUploads();
  const [stage, setStage] = useState<UploadStage | null>(null);
  const [result, setResult] = useState<{ done: boolean; message: string } | null>(null);
  // Closing the form stops a replacement that has not taken effect yet.
  const stop = useRef(new AbortController());
  useEffect(() => {
    const current = stop.current;
    return () => current.abort();
  }, []);
  const replace = async () => {
    setResult(null);
    try {
      const [file] = await pickFiles(false, DOCUMENT_MAX_BYTES);
      if (!file) return;
      const problem = fileProblem(file);
      if (problem) throw new Error(problem);
      onBusy(true);
      const draft = await uploadFile(file, stop.current.signal, setStage);
      await action('shared-replace', post.id, draft.draftId).catch(failure => {
        discard(draft.draftId);
        throw failure;
      });
      setResult({ done: true, message: t('File replaced.') });
      onChanged();
    } catch (problem) {
      if (problem instanceof Cancelled) return;
      setResult({ done: false, message: messageOf(problem) });
    }
    setStage(null);
    onBusy(false);
  };
  return (
    <View style={{ gap: space.sm }}>
      <AppText role="heading" accessibilityRole="header">
        {t('File')}
      </AppText>
      <AppText numberOfLines={2}>{post.file!.name}</AppText>
      <AppText role="secondary" tone="muted">
        {t('Replacing it takes effect right away. The current version is kept for {count} days.', {
          count: KEEP_DAYS,
        })}
      </AppText>
      <Button variant="tonal" testID="shared-replace" disabled={stage !== null} onPress={() => void replace()}>
        {stage?.stage === 'uploading'
          ? `${stage.percent}%`
          : stage
          ? t('Checking the file…')
          : t('Replace file')}
      </Button>
      {result ? (
        <AppText role="secondary" tone={result.done ? 'muted' : 'danger'} accessibilityRole="alert">
          {result.message}
        </AppText>
      ) : null}
    </View>
  );
}
