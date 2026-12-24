import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { AppText, Avatar } from '../components';
import { STATUS_LABELS } from '../status/common/status';
import { useStatusOf } from '../status/context';
import { t } from '../i18n';
import { Icon } from '../icons';
import { timeLabel } from '../labels';
import type { ThreadRow } from '../model';
import { radius, space, TARGET, usePalette } from '../theme';
import type { ChatMessage } from '../types';
import { splitMentions } from './common/mentions';
import { FileViews } from './FileViews';

const AVATAR = 32;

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
  marked = false,
  onOptions,
  onReact,
}: {
  row: ThreadRow;
  /** Name and avatar, which a conversation between two people does not need. */
  showSender: boolean;
  /** Stands out for a moment: a notification led here. */
  marked?: boolean;
  onOptions?: (message: ChatMessage) => void;
  onReact?: (message: ChatMessage, emoji: string) => void;
}) {
  const c = usePalette();
  const statusOf = useStatusOf();
  const mine = message.isMine;
  const name = message.sender?.displayName || t('Family member');
  const others = showSender && !mine;
  const removed = Boolean(message.deletedAt);
  const files = removed ? [] : message.attachments;
  const text = removed ? t('Message removed') : message.body;
  const options =
    onOptions && !message.pending && !removed ? () => onOptions(message) : undefined;
  const time = timeLabel(message.createdAt);
  // The drawing on the avatar, for TalkBack: once per run of messages.
  const status = others && first ? statusOf(message.sender?.memberId) : null;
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
          {first ? <Avatar name={name} url={message.sender?.avatarUrl} size={AVATAR} member={message.sender?.memberId} /> : null}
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
            borderColor: marked ? c.primary : mine ? c.tint : c.line,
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
            accessibilityValue={{ text: [status && t(STATUS_LABELS[status.state]), time, ...states].filter(Boolean).join(', ') }}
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
                  {message.replyTo.body || (message.replyTo.deleted ? t('Message removed') : t('Attachment'))}
                </AppText>
              </View>
            ) : null}
            {text ? (
              <AppText tone={removed ? 'muted' : 'text'} style={removed ? { fontStyle: 'italic' } : undefined}>
                {message.mentions?.length && !removed
                  ? splitMentions(text, message.mentions).map((part, index) =>
                      part.mention ? (
                        <Text key={index} style={{ fontWeight: '600', color: mine ? c.onTint : c.primary }}>
                          {part.text}
                        </Text>
                      ) : (
                        part.text
                      ),
                    )
                  : text}
              </AppText>
            ) : null}
          </View>
          <FileViews
            files={files}
            voiceSeconds={message.voiceDurationMs ? message.voiceDurationMs / 1000 : undefined}
            onLongPress={options}
          />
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
