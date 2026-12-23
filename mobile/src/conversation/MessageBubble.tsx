import React, { useState } from 'react';
import { Image, Linking, Pressable, View } from 'react-native';
import { AppText, Avatar, ImageViewer } from '../components';
import { t } from '../i18n';
import { Icon, type IconName } from '../icons';
import { duration, fileSize, timeLabel } from '../labels';
import type { ThreadRow } from '../model';
import { download } from '../native';
import { radius, space, TARGET, usePalette } from '../theme';
import type { ChatMessage } from '../types';
import { notifyError } from '../ui';

const AVATAR = 32;
type Attachment = ChatMessage['attachments'][number];

function AttachmentView({
  attachment,
  seconds,
  onLongPress,
}: {
  attachment: Attachment;
  /** Length of a voice message. */
  seconds?: number;
  onLongPress?: () => void;
}) {
  const c = usePalette();
  const [open, setOpen] = useState(false);
  const { url, fileName, mimeType, size } = attachment;
  const save = () => {
    if (url) void download(url, fileName, mimeType).catch(notifyError);
  };
  if (mimeType.startsWith('image/') && url)
    return (
      <>
        <Pressable
          accessibilityRole="imagebutton"
          accessibilityLabel={fileName}
          onPress={() => setOpen(true)}
          onLongPress={onLongPress}
        >
          <Image
            source={{ uri: url }}
            style={{ width: 220, height: 165, borderRadius: radius.chip, backgroundColor: c.subtle }}
          />
        </Pressable>
        {open ? (
          <ImageViewer
            uri={url}
            name={fileName}
            onClose={() => setOpen(false)}
            onDownload={save}
          />
        ) : null}
      </>
    );
  const voice = mimeType.startsWith('audio/');
  const plays = voice || mimeType.startsWith('video/');
  const icon: IconName = plays ? 'play' : 'file';
  const title = seconds !== undefined ? t('Voice message') : fileName;
  const detail = seconds !== undefined ? duration(seconds) : size ? fileSize(size) : '';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        voice ? t('Play voice message') : plays ? title : t('Download {title}', { title }),
        detail,
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityState={{ disabled: !url }}
      disabled={!url}
      onPress={() => {
        if (plays && url) void Linking.openURL(url).catch(notifyError);
        else save();
      }}
      onLongPress={onLongPress}
      style={({ pressed }) => ({
        minHeight: TARGET,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: radius.chip,
          backgroundColor: c.subtle,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={icon} color={c.primary} />
      </View>
      <View style={{ flexShrink: 1 }}>
        <AppText role="secondary" numberOfLines={2} style={{ fontWeight: '600' }}>
          {title}
        </AppText>
        {detail ? (
          <AppText role="caption" tone="muted">
            {detail}
          </AppText>
        ) : null}
      </View>
    </Pressable>
  );
}

function Reactions({
  message,
  onReact,
}: {
  message: ChatMessage;
  onReact?: (message: ChatMessage, emoji: string) => void;
}) {
  const c = usePalette();
  if (!message.reactions.length || message.deletedAt) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {message.reactions.map(({ emoji, count, reactedByMe }) => (
        <Pressable
          key={emoji}
          accessibilityRole="button"
          accessibilityLabel={`${emoji} ${count}`}
          accessibilityState={{ selected: reactedByMe, disabled: !onReact }}
          disabled={!onReact}
          onPress={() => onReact?.(message, emoji)}
          // A small chip inside a full touch target.
          style={{ minHeight: TARGET, minWidth: TARGET, justifyContent: 'center' }}
        >
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'center',
              paddingHorizontal: space.sm,
              paddingVertical: space.xs,
              borderRadius: radius.full,
              borderWidth: 1,
              borderColor: reactedByMe ? c.primary : c.line,
              backgroundColor: reactedByMe ? c.tint : c.surface,
            }}
          >
            <AppText
              role="secondary"
              style={{
                color: reactedByMe ? c.onTint : c.text,
                fontWeight: reactedByMe ? '600' : '400',
              }}
            >
              {emoji} {count}
            </AppText>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

export function MessageBubble({
  row: { message, first, last },
  showSender,
  onOptions,
  onReact,
}: {
  row: ThreadRow;
  /** Name and avatar, which a conversation between two people does not need. */
  showSender: boolean;
  onOptions?: (message: ChatMessage) => void;
  onReact?: (message: ChatMessage, emoji: string) => void;
}) {
  const c = usePalette();
  const mine = message.isMine;
  const name = message.sender?.displayName || t('Family member');
  const others = showSender && !mine;
  const removed = Boolean(message.deletedAt);
  const files = removed ? [] : message.attachments;
  const text = removed ? t('Message removed') : message.body;
  const options =
    onOptions && !message.pending && !removed ? () => onOptions(message) : undefined;
  const time = timeLabel(message.createdAt);
  const states = [
    message.isPinned && t('Pinned'),
    message.isSavedByMe && t('Saved'),
    message.editedAt && !removed && t('edited'),
    message.pending && t('Sending…'),
  ].filter(Boolean);
  // One time per run is enough to read; TalkBack still gets each one.
  const marks = last && !message.pending ? [...states, time] : states;
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: space.sm,
        paddingTop: first ? space.md : space.xs,
        justifyContent: mine ? 'flex-end' : 'flex-start',
      }}
    >
      {others ? (
        <View
          style={{ width: AVATAR }}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {first ? <Avatar name={name} url={message.sender?.avatarUrl} size={AVATAR} /> : null}
        </View>
      ) : null}
      <View style={{ maxWidth: '82%', alignItems: mine ? 'flex-end' : 'flex-start' }}>
        {/* Touch opens the options anywhere on the bubble; TalkBack does it on the text. */}
        <Pressable
          accessible={false}
          onLongPress={options}
          delayLongPress={350}
          style={{
            backgroundColor: mine ? c.tint : c.surface,
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: mine ? c.tint : c.line,
            paddingHorizontal: space.md,
            paddingVertical: space.sm,
            gap: space.xs,
            opacity: message.pending ? 0.6 : 1,
          }}
        >
          <View
            accessible
            accessibilityRole={options ? 'button' : undefined}
            accessibilityLabel={
              options
                ? t('{name}: {message}. Hold for message options.', { name, message: text })
                : `${name}: ${text}`
            }
            accessibilityValue={{ text: [time, ...states].join(', ') }}
            accessibilityActions={
              options
                ? [
                    { name: 'activate', label: t('Message options') },
                    { name: 'longpress', label: t('Message options') },
                  ]
                : undefined
            }
            onAccessibilityAction={options}
            style={{ gap: space.xs }}
          >
            {others && first ? (
              <AppText role="secondary" tone="primary" style={{ fontWeight: '600' }}>
                {name}
              </AppText>
            ) : null}
            {message.replyTo && !removed ? (
              <View
                style={{
                  paddingLeft: space.sm,
                  borderLeftWidth: 3,
                  borderLeftColor: c.primary,
                }}
              >
                <AppText role="caption" tone="muted">
                  {message.replyTo.sender?.displayName || t('Reply')}
                </AppText>
                <AppText role="secondary" tone="muted" numberOfLines={2}>
                  {message.replyTo.body || t('Message removed')}
                </AppText>
              </View>
            ) : null}
            {text ? (
              <AppText tone={removed ? 'muted' : 'text'} style={removed ? { fontStyle: 'italic' } : undefined}>
                {text}
              </AppText>
            ) : null}
          </View>
          {files.map(file => (
            <AttachmentView
              key={file.id}
              attachment={file}
              seconds={
                file.mimeType.startsWith('audio/') && message.voiceDurationMs
                  ? Math.round(message.voiceDurationMs / 1000)
                  : undefined
              }
              onLongPress={options}
            />
          ))}
          {marks.length ? (
            <View
              // Already read out with the text.
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: space.xs,
              }}
            >
              <AppText role="caption" tone="muted">
                {marks.join(' · ')}
              </AppText>
              {mine && last && !message.pending ? (
                <Icon name="check" color={c.muted} size={12} />
              ) : null}
            </View>
          ) : null}
        </Pressable>
        <Reactions message={message} onReact={onReact} />
      </View>
    </View>
  );
}
