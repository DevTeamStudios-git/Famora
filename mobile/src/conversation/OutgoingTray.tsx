import React, { useState } from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { AppText, IconButton, ImageViewer } from '../components';
import { t } from '../i18n';
import { Icon } from '../icons';
import { fileSize } from '../labels';
import { radius, space, TARGET, usePalette } from '../theme';
import { clock } from './common/files';
import { TypeTile, VideoScreen } from './FileViews';
import { toggle, usePlayer } from './player';
import type { OutgoingFile, OutgoingFiles } from './useOutgoingFiles';

const CARD = 156;

/** The chosen files, before the message is sent. */
export function OutgoingTray({ files, retry, remove }: Pick<OutgoingFiles, 'files' | 'retry' | 'remove'>) {
  if (!files.length) return null;
  return (
    <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.sm }}>
      {files.map(file => (
        <Card key={file.id} file={file} onRetry={() => retry(file)} onRemove={() => remove(file)} />
      ))}
    </ScrollView>
  );
}

function Card({ file, onRetry, onRemove }: { file: OutgoingFile; onRetry: () => void; onRemove: () => void }) {
  const c = usePalette();
  const player = usePlayer();
  const [open, setOpen] = useState(false);
  const { name, view, status, details = {} } = file;
  const picture = view === 'image' ? file.uri : details.posterUri;
  const playing = player.track?.id === file.id && player.playing;
  const opens = view === 'image' || view === 'video' || view === 'audio';
  const { durationMs, pages } = details;
  const detail = [
    durationMs ? clock(durationMs) : pages ? (pages === 1 ? t('1 page') : t('{count} pages', { count: pages })) : null,
    fileSize(file.size),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View
      testID={file.id}
      style={{ width: CARD, borderRadius: radius.chip, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, overflow: 'hidden' }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          view === 'image'
            ? t('Open {name}', { name })
            : playing
            ? t('Pause {name}', { name })
            : opens
            ? t('Play {name}', { name })
            : name
        }
        disabled={!opens}
        onPress={() => (view === 'audio' ? toggle({ id: file.id, uri: file.uri }) : setOpen(true))}
        style={{ height: 88, backgroundColor: c.subtle, alignItems: 'center', justifyContent: 'center' }}
      >
        {picture ? (
          <Image source={{ uri: picture }} style={{ position: 'absolute', width: '100%', height: '100%' }} />
        ) : details.excerpt ? (
          <AppText role="caption" tone="muted" numberOfLines={5} style={{ alignSelf: 'stretch', padding: space.sm }}>
            {details.excerpt}
          </AppText>
        ) : view === 'audio' || view === 'video' ? null : (
          <TypeTile name={name} />
        )}
        {view === 'audio' || view === 'video' ? (
          <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={playing ? 'pause' : 'play'} color="#fff" size={16} />
          </View>
        ) : null}
      </Pressable>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.sm }}>
        <View style={{ flex: 1, paddingVertical: space.xs }}>
          <AppText role="caption" numberOfLines={1} style={{ fontWeight: '600' }}>
            {name}
          </AppText>
          {status === 'uploading' ? (
            <View
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={t('Uploading {name}', { name })}
              accessibilityValue={{ min: 0, max: 100, now: file.percent }}
              style={{ gap: 3 }}
            >
              <AppText role="caption" tone="muted">
                {file.percent}%
              </AppText>
              <View style={{ height: 3, borderRadius: 2, backgroundColor: c.line }}>
                <View style={{ height: 3, borderRadius: 2, width: `${file.percent}%`, backgroundColor: c.primary }} />
              </View>
            </View>
          ) : (
            <AppText role="caption" tone={status === 'error' ? 'danger' : 'muted'} numberOfLines={status === 'uploaded' ? 1 : 4}>
              {status === 'error'
                ? file.error
                : status === 'held'
                ? t("You're on mobile data and this video is {size}.", { size: fileSize(file.size) })
                : detail}
            </AppText>
          )}
          {status === 'error' || status === 'held' ? (
            <Pressable
              accessibilityRole="button"
              testID={`${file.id}-retry`}
              onPress={onRetry}
              style={{ minHeight: TARGET, justifyContent: 'center' }}
            >
              <AppText role="caption" tone="primary" style={{ fontWeight: '600' }}>
                {status === 'error' ? t('Try again') : t('Upload anyway')}
              </AppText>
            </Pressable>
          ) : null}
        </View>
        <IconButton
          icon="close"
          label={status === 'uploading' ? t('Cancel the upload of {name}', { name }) : t('Remove {name}', { name })}
          onPress={onRemove}
        />
      </View>
      {open && view === 'image' ? <ImageViewer uri={file.uri} name={name} onClose={() => setOpen(false)} /> : null}
      {open && view === 'video' ? (
        <VideoScreen track={{ id: file.id, uri: file.uri }} name={name} onClose={() => setOpen(false)} />
      ) : null}
    </View>
  );
}
