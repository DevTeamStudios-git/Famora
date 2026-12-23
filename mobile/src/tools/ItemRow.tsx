import React from 'react';
import { Image, Pressable, View } from 'react-native';
import { AppText, Avatar, IconButton, ListRow } from '../components';
import { t } from '../i18n';
import { Icon, type IconName } from '../icons';
import { shortDay } from '../labels';
import { radius, space, TARGET, usePalette } from '../theme';
import type { Workspace, WorkspaceItem } from '../types';
import { assignee, contactFacts, fileFacts, fileType, isDone, isOverdue, rowDetail } from './facts';

/** The round box that completes a task. */
export function DoneBox({
  item,
  disabled,
  onToggle,
}: {
  item: WorkspaceItem;
  disabled: boolean;
  onToggle: () => void;
}) {
  const c = usePalette();
  const done = isDone(item);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={t('Complete {title}', { title: item.title })}
      accessibilityState={{ checked: done, disabled }}
      testID={`task-done-${item.id}`}
      disabled={disabled}
      onPress={onToggle}
      style={({ pressed }) => ({
        width: TARGET,
        height: TARGET,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled || pressed ? 0.45 : 1,
      })}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: radius.full,
          borderWidth: 2,
          borderColor: done ? c.primary : c.muted,
          backgroundColor: done ? c.primary : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {done ? <Icon name="check" color={c.onPrimary} size={14} /> : null}
      </View>
    </Pressable>
  );
}

function TypeTile({ icon }: { icon: IconName }) {
  const c = usePalette();
  return (
    <View
      style={{
        width: 40,
        height: 40,
        borderRadius: radius.chip,
        backgroundColor: c.tint,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={icon} color={c.onTint} />
    </View>
  );
}

export function ItemRow({
  kind,
  item,
  members,
  onOpen,
  onToggle,
  onVisit,
  onDownload,
}: {
  kind: string;
  item: WorkspaceItem;
  members: Workspace['members'];
  onOpen: () => void;
  /** Missing when this member may not change the task. */
  onToggle?: () => void;
  onVisit: (url: string) => void;
  onDownload: () => void;
}) {
  const now = new Date();
  const person = kind === 'tasks' ? assignee(item, members) : '';
  const detail = item.pending ? t('Saving…') : rowDetail(kind, item, now);
  const reach =
    kind === 'contacts'
      ? contactFacts(item).find(fact => fact.icon === 'phone' || fact.icon === 'mail')
      : undefined;
  return (
    <View style={{ opacity: item.pending ? 0.6 : 1 }}>
      <ListRow
        testID={`item-${item.id}`}
        title={item.title}
        detail={detail || undefined}
        detailTone={kind === 'tasks' && !item.pending && isOverdue(item, now) ? 'danger' : 'muted'}
        done={kind === 'tasks' && isDone(item)}
        accessibilityLabel={[
          item.title,
          detail,
          person && t('Assigned to {name}', { name: person }),
        ]
          .filter(Boolean)
          .join(', ')}
        start={
          kind === 'tasks' ? (
            <DoneBox item={item} disabled={!onToggle || !!item.pending} onToggle={() => onToggle?.()} />
          ) : undefined
        }
        leading={
          kind === 'contacts' ? (
            <Avatar name={item.title} size={40} />
          ) : kind === 'files' ? (
            <TypeTile icon={fileType(fileFacts(item).mime).icon} />
          ) : undefined
        }
        trailing={person ? <Avatar name={person} size={28} /> : undefined}
        action={
          reach ? (
            <IconButton
              icon={reach.icon}
              label={
                reach.icon === 'phone'
                  ? t('Call {name}', { name: item.title })
                  : t('Email {name}', { name: item.title })
              }
              onPress={() => onVisit(reach.url!)}
            />
          ) : kind === 'files' && item.url ? (
            <IconButton
              icon="download"
              label={t('Download {title}', { title: item.title })}
              onPress={onDownload}
            />
          ) : undefined
        }
        onPress={onOpen}
      />
    </View>
  );
}

/** One picture of the memories grid. */
export function MemoryTile({
  item,
  width,
  onOpen,
  onBroken,
}: {
  item: WorkspaceItem;
  width: number;
  onOpen: () => void;
  /** Its link lasts a few minutes and may have run out. */
  onBroken: () => void;
}) {
  const c = usePalette();
  const film = !!item.mediaType?.startsWith('video/');
  const taken = item.values.takenAt ? `${item.values.takenAt}T12:00:00` : '';
  const detail = item.pending ? t('Saving…') : taken && shortDay(taken);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[film && t('Video'), item.title, detail].filter(Boolean).join(', ')}
      testID={`item-${item.id}`}
      onPress={onOpen}
      style={({ pressed }) => ({ width, opacity: item.pending || pressed ? 0.6 : 1 })}
    >
      <View
        style={{
          width,
          height: width,
          borderRadius: radius.card,
          backgroundColor: c.subtle,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {item.url && !film ? (
          <Image
            source={{ uri: item.url }}
            onError={onBroken}
            style={{ width: '100%', height: '100%' }}
          />
        ) : (
          <Icon name={film ? 'play' : 'memories'} color={c.muted} size={32} />
        )}
      </View>
      <View style={{ paddingVertical: space.sm, paddingHorizontal: space.xs }}>
        <AppText role="secondary" numberOfLines={2} style={{ fontWeight: '600' }}>
          {item.title}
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
