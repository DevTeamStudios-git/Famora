import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, View } from 'react-native';
import { AppText, Button, Chip } from '../components';
import { VideoPlayer } from '../games/video';
import { t } from '../i18n';
import { readTextFile } from '../native';
import { radius, space, usePalette } from '../theme';
import { notifyError } from '../ui';
import { DOCUMENT_MAX_BYTES, sharedFileType } from './common/config';
import { Markdown } from './Markdown';
import { Preview } from './Preview';
import type { SharedDetail } from './types';
import { useCopy, useFiles } from './usePostActions';

/** Shown at first, and added by each "Show more". Keeps big files smooth. */
export const LINES = 300;
export const CHARACTERS = 20_000;
/** Longer Markdown is shown as plain text. */
export const FORMATTED = 100_000;

function Frame({ children }: { children: React.ReactNode }) {
  const c = usePalette();
  return (
    <View
      style={{
        backgroundColor: c.surface,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: c.line,
        overflow: 'hidden',
      }}
    >
      {children}
    </View>
  );
}

export function Viewer({ post }: { post: SharedDetail }) {
  const { save, view } = useFiles();
  if (post.link && post.preview.youtubeId)
    return (
      <VideoPlayer
        source={{ kind: 'youtube', videoId: post.preview.youtubeId }}
        uploadUrl={null}
        loadingUrl={false}
        title={post.title}
        video={undefined}
        now={Date.now}
        role="viewer"
        follow={false}
        controls
      />
    );
  const type = post.file ? sharedFileType(post.file.name) : null;
  // Another file under the same post starts afresh.
  if (type?.text) return <TextFile key={`${post.file!.name}-${post.file!.size}`} post={post} />;
  const { link } = post;
  const pdf = post.file?.ext === 'pdf';
  return (
    <Frame>
      <Preview post={post} />
      <View style={{ padding: space.lg, gap: space.md }}>
        {link ? (
          <>
            <View>
              <AppText style={{ fontWeight: '600' }}>{link.domain}</AppText>
              {link.secure ? null : (
                <AppText role="secondary" tone="danger">
                  {t('Not secure')}
                </AppText>
              )}
              <AppText role="secondary" tone="muted" numberOfLines={2} selectable>
                {link.url}
              </AppText>
            </View>
            <Button
              icon="link"
              testID="shared-visit"
              onPress={() => void Linking.openURL(link.url).catch(notifyError)}
            >
              {t('Open {domain}', { domain: link.domain })}
            </Button>
          </>
        ) : pdf ? (
          <OpenPdf open={() => view(post.id)} />
        ) : post.can.download ? (
          <>
            <AppText role="secondary" tone="muted">
              {t('This kind of file opens in an app on your device.')}
            </AppText>
            <Button icon="download" testID="shared-save" onPress={() => void save(post.id)}>
              {t('Download')}
            </Button>
          </>
        ) : (
          <AppText role="secondary" tone="muted">
            {t('The author turned off downloads for this file.')}
          </AppText>
        )}
      </View>
    </Frame>
  );
}

function OpenPdf({ open }: { open: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      icon="file"
      testID="shared-view"
      disabled={busy}
      onPress={() => {
        setBusy(true);
        void open().finally(() => setBusy(false));
      }}
    >
      {busy ? t('Loading…') : t('Open')}
    </Button>
  );
}

function TextFile({ post }: { post: SharedDetail }) {
  const c = usePalette();
  const { address } = useFiles();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const { id } = post;
  const load = useCallback(async () => {
    setError('');
    const file = await address(id, 'view');
    return readTextFile(file.url, DOCUMENT_MAX_BYTES).catch(() => {
      throw new Error(t('The file could not be opened. Please try again.'));
    });
  }, [address, id]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(
      value => live && setText(value),
      problem => live && setError(problem instanceof Error ? problem.message : String(problem)),
    );
    return () => {
      live = false;
    };
  }, [load, attempt]);

  if (text === null)
    return (
      <Frame>
        <View style={{ padding: space.xl, gap: space.md, alignItems: 'center' }}>
          {error ? (
            <>
              <AppText tone="muted" accessibilityRole="alert" style={{ textAlign: 'center' }}>
                {error}
              </AppText>
              <Button variant="tonal" onPress={() => setAttempt(attempt + 1)}>
                {t('Try again')}
              </Button>
            </>
          ) : (
            <ActivityIndicator color={c.primary} accessibilityLabel={t('Loading…')} />
          )}
        </View>
      </Frame>
    );
  if (post.type === 'CODE') return <Source text={text} />;
  return (
    <Frame>
      <View style={{ padding: space.lg }}>
        {post.file!.ext === 'md' && text.length <= FORMATTED ? (
          <Markdown source={text} />
        ) : (
          <PlainText text={text} />
        )}
      </View>
    </Frame>
  );
}

export function PlainText({ text }: { text: string }) {
  const [parts, setParts] = useState(1);
  // One element for each part: Android lays a very long one out slowly.
  const shown = Array.from({ length: parts }, (_, index) =>
    text.slice(index * CHARACTERS, (index + 1) * CHARACTERS),
  );
  return (
    <View>
      {shown.map((part, index) => (
        <AppText key={index} selectable>
          {part}
        </AppText>
      ))}
      {parts * CHARACTERS < text.length ? <More onPress={() => setParts(parts + 1)} /> : null}
    </View>
  );
}

/** The part of a code file to show. A minified file is one endless line, so length counts too. */
export function sourceLines(text: string, parts: number): { lines: string[]; more: boolean } {
  const whole = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const all = whole.slice(0, parts * CHARACTERS).split('\n');
  const lines = all.slice(0, parts * LINES);
  return { lines, more: whole.length > parts * CHARACTERS || all.length > lines.length };
}

/** Code is only ever shown, never run. */
export function Source({ text }: { text: string }) {
  const c = usePalette();
  const copy = useCopy();
  const [wrap, setWrap] = useState(false);
  const [parts, setParts] = useState(1);
  const { lines, more } = useMemo(() => sourceLines(text, parts), [text, parts]);
  const digits = String(lines.length).length;
  const mono = { fontFamily: 'monospace' } as const;
  const rows = (
    <View style={{ paddingVertical: space.md }}>
      {lines.map((line, index) => (
        <View key={index} style={{ flexDirection: 'row' }}>
          <AppText
            role="secondary"
            tone="muted"
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={[
              mono,
              { minWidth: (digits + 2) * 9 * c.fontScale, paddingHorizontal: space.sm, textAlign: 'right' },
            ]}
          >
            {index + 1}
          </AppText>
          <AppText
            selectable
            role="secondary"
            // Without wrapping, a line still ends somewhere: Android can't draw endless ones.
            style={[mono, wrap ? { flex: 1 } : { maxWidth: 3000 }, { paddingRight: space.lg }]}
          >
            {line || ' '}
          </AppText>
        </View>
      ))}
    </View>
  );
  return (
    <Frame>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'flex-end',
          flexWrap: 'wrap',
          gap: space.sm,
          paddingHorizontal: space.md,
          borderBottomWidth: 1,
          borderBottomColor: c.line,
        }}
      >
        <Chip label={t('Wrap lines')} selected={wrap} testID="source-wrap" onPress={() => setWrap(!wrap)} />
        <Chip label={t('Copy')} testID="source-copy" onPress={() => void copy(text, t('Copied.'))} />
      </View>
      {wrap ? rows : <ScrollView horizontal>{rows}</ScrollView>}
      {more ? <More onPress={() => setParts(parts + 1)} /> : null}
    </Frame>
  );
}

const More = ({ onPress }: { onPress: () => void }) => (
  <Button variant="text" testID="viewer-more" onPress={onPress}>
    {t('Show more')}
  </Button>
);
