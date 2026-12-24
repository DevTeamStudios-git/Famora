import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, View } from 'react-native';
import Video from 'react-native-video';
import { AppText, Button, FullScreen, IconButton, ImageViewer } from '../components';
import { t } from '../i18n';
import { Icon } from '../icons';
import { fileSize } from '../labels';
import { openFile, readTextFile } from '../native';
import { FORMATTED, PlainText } from '../shared/Viewer';
import { Markdown } from '../shared/Markdown';
import { radius, space, TARGET, usePalette } from '../theme';
import type { ChatAttachment } from '../types';
import { notifyError } from '../ui';
import { clock, MAX_BYTES, typeLabel, viewOf } from './common/files';
import { nextSpeed, pause, seek, toggle, usePlayer, type Track, type Trouble } from './player';
import { useChatFile } from './useChatFile';

const WIDTH = 252;

/** Why a file isn't showing, with what can be done about it. */
function TroubleNote({
  trouble,
  onRetry,
  onDownload,
}: {
  trouble: Trouble;
  onRetry: () => void;
  onDownload: () => void;
}) {
  return (
    <View style={{ gap: space.sm }}>
      <AppText role="secondary" tone="muted" accessibilityRole="alert">
        {trouble === 'link'
          ? t('The file could not be opened. Please try again.')
          : t("This phone can't play or show this file. You can still download it.")}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {trouble === 'link' ? (
          <Button variant="tonal" onPress={onRetry}>
            {t('Try again')}
          </Button>
        ) : null}
        <Button variant="tonal" icon="download" onPress={onDownload}>
          {t('Download')}
        </Button>
      </View>
    </View>
  );
}

/** Where a sound is; touch or drag to go elsewhere in it. */
function SeekBar({ at, length, label, onSeek }: { at: number; length: number; label: string; onSeek?: (at: number) => void }) {
  const c = usePalette();
  const [width, setWidth] = useState(0);
  const [dragged, setDragged] = useState<number | null>(null);
  const shown = dragged ?? at;
  const share = length ? Math.min(1, shown / length) : 0;
  const to = (x: number) => (width ? Math.min(1, Math.max(0, x / width)) * length : 0);
  const enabled = Boolean(onSeek && length);
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      accessibilityValue={{ text: `${clock(shown * 1000)} / ${clock(length * 1000)}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={event => onSeek?.(at + (event.nativeEvent.actionName === 'increment' ? 10 : -10))}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => enabled}
      // The list must not take the drag over.
      onResponderTerminationRequest={() => false}
      onResponderGrant={event => setDragged(to(event.nativeEvent.locationX))}
      onResponderMove={event => setDragged(to(event.nativeEvent.locationX))}
      onResponderRelease={event => {
        onSeek?.(to(event.nativeEvent.locationX));
        setDragged(null);
      }}
      onResponderTerminate={() => setDragged(null)}
      style={{ flex: 1, height: TARGET, justifyContent: 'center' }}
    >
      {/* Not touchable themselves, so positions are always within the whole bar. */}
      <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: c.line }}>
        <View style={{ height: 4, borderRadius: 2, width: `${share * 100}%`, backgroundColor: c.primary }} />
      </View>
      <View
        pointerEvents="none"
        style={{ position: 'absolute', left: share * Math.max(0, width - 12), width: 12, height: 12, borderRadius: 6, backgroundColor: c.primary }}
      />
    </View>
  );
}

/** A sound file or a voice message. */
function Sound({ file, seconds }: { file: ChatAttachment; seconds?: number }) {
  const c = usePalette();
  const { url, renew, save } = useChatFile(file);
  const player = usePlayer();
  const voice = seconds !== undefined;
  const name = voice ? t('Voice message') : file.fileName;
  const mine = player.track?.id === file.id;
  const length = (mine && player.length) || (file.durationMs ? file.durationMs / 1000 : seconds ?? 0);
  const at = mine ? player.at : 0;
  const playing = mine && player.playing;
  const play = async () => {
    const uri = url ?? (await renew());
    if (uri) toggle({ id: file.id, uri, renew });
    else notifyError(new Error(t('The file could not be opened. Please try again.')));
  };
  return (
    <View style={{ width: WIDTH }}>
      {voice ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <AppText role="secondary" numberOfLines={2} style={{ fontWeight: '600' }}>
              {name}
            </AppText>
            <AppText role="caption" tone="muted">
              {fileSize(file.size)}
            </AppText>
          </View>
          <IconButton icon="download" label={t('Download {title}', { title: name })} onPress={() => void save()} />
        </View>
      )}
      {mine && player.trouble ? (
        <TroubleNote trouble={player.trouble} onRetry={() => void play()} onDownload={() => void save()} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <IconButton
            filled
            icon={playing ? 'pause' : 'play'}
            label={playing ? t('Pause {name}', { name }) : t('Play {name}', { name })}
            testID={`play-${file.id}`}
            onPress={() => void play()}
          />
          <SeekBar at={at} length={length} label={t('Position in {name}', { name })} onSeek={mine ? seek : undefined} />
          <AppText role="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
            {at || length ? clock((at || length) * 1000) : ''}
          </AppText>
          {mine ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Playback speed: {speed}×', { speed: player.rate })}
              testID="player-speed"
              onPress={nextSpeed}
              style={{ minWidth: TARGET - 8, height: TARGET, alignItems: 'center', justifyContent: 'center' }}
            >
              <AppText role="caption" style={{ fontWeight: '600', color: c.primary }}>
                {player.rate}×
              </AppText>
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}

/** Plays a video on the whole screen, with the player's own controls. */
export function VideoScreen({
  track,
  name,
  onClose,
  onDownload,
}: {
  track: Track;
  name: string;
  onClose: () => void;
  onDownload?: () => void;
}) {
  const c = usePalette();
  const [uri, setUri] = useState(track.uri);
  const [renewed, setRenewed] = useState(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(pause, []);
  const again = async () => {
    setTrouble(null);
    setLoading(true);
    const fresh = await track.renew?.();
    if (fresh) setUri(fresh);
    else setTrouble('link');
  };
  return (
    <FullScreen name={name} onClose={onClose} onDownload={onDownload}>
      {trouble ? (
        <View style={{ padding: space.xl }}>
          <TroubleNote trouble={trouble} onRetry={() => void again()} onDownload={() => onDownload?.()} />
        </View>
      ) : (
        <View style={{ flex: 1, justifyContent: 'center', backgroundColor: '#000' }}>
          <Video
            source={{ uri }}
            controls
            testID="video"
            resizeMode="contain"
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
            onLoad={() => {
              setLoading(false);
              setRenewed(false);
            }}
            onError={() => {
              if (renewed || !track.renew) return setTrouble('format');
              setRenewed(true);
              void again();
            }}
          />
          {loading ? (
            <ActivityIndicator color={c.dark ? c.primary : '#fff'} accessibilityLabel={t('Loading…')} />
          ) : null}
        </View>
      )}
    </FullScreen>
  );
}

function VideoCard({ file, onLongPress }: { file: ChatAttachment; onLongPress?: () => void }) {
  const { url, posterUrl, renew, save } = useChatFile(file);
  const [track, setTrack] = useState<Track | null>(null);
  const ratio = file.width && file.height ? Math.min(2, Math.max(0.6, file.width / file.height)) : 16 / 9;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('Play {name}', { name: file.fileName })}${file.durationMs ? `, ${clock(file.durationMs)}` : ''}`}
        testID={`play-${file.id}`}
        onPress={async () => {
          const uri = url ?? (await renew());
          if (uri) setTrack({ id: file.id, uri, renew });
          else notifyError(new Error(t('The file could not be opened. Please try again.')));
        }}
        onLongPress={onLongPress}
        style={{ width: WIDTH, aspectRatio: ratio, borderRadius: radius.chip, overflow: 'hidden', backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}
      >
        {posterUrl ? (
          <Image source={{ uri: posterUrl }} style={{ position: 'absolute', width: '100%', height: '100%' }} />
        ) : null}
        <View style={{ width: TARGET, height: TARGET, borderRadius: TARGET / 2, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="play" color="#fff" />
        </View>
        {file.durationMs ? (
          <View style={{ position: 'absolute', right: space.sm, bottom: space.sm, paddingHorizontal: 6, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.65)' }}>
            <AppText role="caption" style={{ color: '#fff' }}>
              {clock(file.durationMs)}
            </AppText>
          </View>
        ) : null}
      </Pressable>
      {track ? (
        <VideoScreen track={track} name={file.fileName} onClose={() => setTrack(null)} onDownload={() => void save()} />
      ) : null}
    </>
  );
}

function TextScreen({ file, onClose }: { file: ChatAttachment; onClose: () => void }) {
  const c = usePalette();
  const { renew, save } = useChatFile(file);
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    renew()
      .then(url => (url ? readTextFile(url, MAX_BYTES.DOCUMENT) : Promise.reject()))
      .then(
        value => live && setText(value),
        () => live && setFailed(true),
      );
    return () => {
      live = false;
    };
  }, [renew, attempt]);
  return (
    <FullScreen name={file.fileName} detail={fileSize(file.size)} onClose={onClose} onDownload={() => void save()}>
      <ScrollView contentContainerStyle={{ padding: space.lg }}>
        {failed ? (
          <TroubleNote
            trouble="link"
            onRetry={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
            onDownload={() => void save()}
          />
        ) : text === null ? (
          <ActivityIndicator color={c.primary} accessibilityLabel={t('Loading…')} />
        ) : !text.trim() ? (
          <AppText tone="muted">{t('This file is empty.')}</AppText>
        ) : viewOf(file.mimeType) === 'text' && file.mimeType === 'text/markdown' && text.length <= FORMATTED ? (
          <Markdown source={text} />
        ) : (
          <PlainText text={text} />
        )}
      </ScrollView>
    </FullScreen>
  );
}

/** "DOCX" and such, on a tile. */
export function TypeTile({ name }: { name: string }) {
  const c = usePalette();
  return (
    <View style={{ width: 44, height: 44, borderRadius: radius.chip, backgroundColor: c.subtle, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="file" color={c.muted} size={16} />
      <AppText role="caption" tone="muted" allowFontScaling={false} style={{ fontSize: 10, lineHeight: 13 }}>
        {typeLabel(name)}
      </AppText>
    </View>
  );
}

/** A PDF's first page, a text's first lines, or a tile for the rest. */
function DocumentCard({ file, onLongPress }: { file: ChatAttachment; onLongPress?: () => void }) {
  const c = usePalette();
  const { posterUrl, renew, save } = useChatFile(file);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  /** The shape of the first page: A4 until it is known. */
  const [page, setPage] = useState(0.707);
  const view = viewOf(file.mimeType);
  const pages = file.pages ? (file.pages === 1 ? t('1 page') : t('{count} pages', { count: file.pages })) : null;
  const detail = [pages, fileSize(file.size)].filter(Boolean).join(' · ');
  const openPdf = async () => {
    setBusy(true);
    try {
      const url = await renew();
      if (!url) throw new Error(t('The file could not be opened. Please try again.'));
      await openFile(url, file.fileName, 'application/pdf', MAX_BYTES.DOCUMENT);
    } catch (problem) {
      // Without a PDF app, the file itself is still useful.
      if ((problem as { code?: string }).code === 'NO_APP') await save();
      else notifyError(problem);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${
          view === 'file' ? t('Download {title}', { title: file.fileName }) : t('Open {name}', { name: file.fileName })
        }, ${detail}`}
        accessibilityState={{ busy }}
        disabled={busy}
        testID={`open-${file.id}`}
        onPress={() => {
          if (view === 'pdf') void openPdf();
          else if (view === 'text') setReading(true);
          else void save();
        }}
        onLongPress={onLongPress}
        style={({ pressed }) => ({
          width: WIDTH,
          borderRadius: radius.chip,
          borderWidth: 1,
          borderColor: c.line,
          overflow: 'hidden',
          backgroundColor: c.surface,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        {posterUrl ? (
          <View style={{ height: 150, overflow: 'hidden', backgroundColor: '#fff' }}>
            {/* The top of the page, at full width. */}
            <Image
              source={{ uri: posterUrl }}
              onLoad={({ nativeEvent: { source } }) => {
                if (source.height) setPage(source.width / source.height);
              }}
              style={{ width: '100%', aspectRatio: page }}
            />
          </View>
        ) : file.excerpt ? (
          <AppText role="caption" tone="muted" numberOfLines={6} style={{ padding: space.md, paddingBottom: space.xs }}>
            {file.excerpt}
          </AppText>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm }}>
          <TypeTile name={file.fileName} />
          <View style={{ flex: 1 }}>
            <AppText role="secondary" numberOfLines={2} style={{ fontWeight: '600' }}>
              {file.fileName}
            </AppText>
            <AppText role="caption" tone="muted">
              {busy ? t('Loading…') : detail}
            </AppText>
          </View>
          {view === 'file' ? <Icon name="download" color={c.muted} /> : null}
        </View>
      </Pressable>
      {reading ? <TextScreen file={file} onClose={() => setReading(false)} /> : null}
    </>
  );
}

function Thumbnail({
  file,
  style,
  onPress,
  onLongPress,
}: {
  file: ChatAttachment;
  style: object;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const c = usePalette();
  const { url, renew } = useChatFile(file);
  const [renewed, setRenewed] = useState(false);
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={file.caption || file.fileName}
      testID={`image-${file.id}`}
      onPress={onPress}
      onLongPress={onLongPress}
      style={[{ borderRadius: radius.chip, overflow: 'hidden', backgroundColor: c.subtle }, style]}
    >
      {url ? (
        <Image
          source={{ uri: url }}
          onLoad={() => setRenewed(false)}
          onError={() => {
            if (renewed) return;
            setRenewed(true);
            void renew();
          }}
          style={{ width: '100%', height: '100%' }}
        />
      ) : null}
    </Pressable>
  );
}

function Gallery({ images, start, onClose }: { images: ChatAttachment[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const image = images[index];
  return (
    <Picture
      key={image.id}
      image={image}
      position={images.length > 1 ? t('{n} of {count}', { n: index + 1, count: images.length }) : undefined}
      onClose={onClose}
      onSwipe={
        images.length > 1
          ? step => setIndex(now => Math.min(images.length - 1, Math.max(0, now + step)))
          : undefined
      }
    />
  );
}

function Picture({
  image,
  position,
  onClose,
  onSwipe,
}: {
  image: ChatAttachment;
  position?: string;
  onClose: () => void;
  onSwipe?: (step: 1 | -1) => void;
}) {
  const { url, renew, save } = useChatFile(image);
  const [renewed, setRenewed] = useState(false);
  return (
    <ImageViewer
      uri={url ?? ''}
      name={image.fileName}
      position={position}
      detail={image.caption || undefined}
      onClose={onClose}
      onSwipe={onSwipe}
      onDownload={() => void save()}
      onError={() => {
        if (renewed) return notifyError(new Error(t('The file could not be opened. Please try again.')));
        setRenewed(true);
        void renew();
      }}
    />
  );
}

/** The files of a message, each shown the way its type deserves. */
export function FileViews({
  files,
  voiceSeconds,
  onLongPress,
}: {
  files: ChatAttachment[];
  /** Set for a voice message: the length of its only file. */
  voiceSeconds?: number;
  onLongPress?: () => void;
}) {
  const [viewing, setViewing] = useState<number | null>(null);
  if (!files.length) return null;
  const images = files.filter(file => viewOf(file.mimeType) === 'image');
  const others = files.filter(file => viewOf(file.mimeType) !== 'image');
  const [only] = images;
  const ratio = only?.width && only.height ? Math.min(2, Math.max(0.6, only.width / only.height)) : 4 / 3;
  const columns = images.length === 2 || images.length === 4 ? 2 : 3;
  const cell = (WIDTH - space.xs * (columns - 1)) / columns;
  const caption = (file: ChatAttachment) =>
    file.caption ? (
      <AppText key={`${file.id}-caption`} role="secondary" style={{ maxWidth: WIDTH }}>
        {file.caption}
      </AppText>
    ) : null;
  return (
    <View style={{ gap: space.sm }}>
      {images.length ? (
        <View style={{ width: WIDTH, flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {images.map((file, index) => (
            <Thumbnail
              key={file.id}
              file={file}
              style={images.length === 1 ? { width: WIDTH, aspectRatio: ratio } : { width: Math.floor(cell), aspectRatio: 1 }}
              onPress={() => setViewing(index)}
              onLongPress={onLongPress}
            />
          ))}
        </View>
      ) : null}
      {images.map(caption)}
      {others.map(file => {
        const view = viewOf(file.mimeType);
        return (
          <View key={file.id} style={{ gap: space.xs }}>
            {voiceSeconds !== undefined || view === 'audio' ? (
              <Sound file={file} seconds={voiceSeconds} />
            ) : view === 'video' ? (
              <VideoCard file={file} onLongPress={onLongPress} />
            ) : (
              <DocumentCard file={file} onLongPress={onLongPress} />
            )}
            {caption(file)}
          </View>
        );
      })}
      {viewing !== null ? <Gallery images={images} start={viewing} onClose={() => setViewing(null)} /> : null}
    </View>
  );
}
