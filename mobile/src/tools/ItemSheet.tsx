import React from 'react';
import { View } from 'react-native';
import {
  AppText,
  Avatar,
  BottomSheet,
  Button,
  IconButton,
  ListGroup,
  ListRow,
  OverflowMenu,
  SectionHeader,
  type MenuItem,
} from '../components';
import { t } from '../i18n';
import { Icon, type IconName } from '../icons';
import { fullWhen, optionLabel, shortDay } from '../labels';
import { space, usePalette } from '../theme';
import type { Workspace, WorkspaceItem } from '../types';
import {
  announcementFacts,
  assignee,
  contactFacts,
  fileFacts,
  fileType,
  isDone,
  isOverdue,
  recipeFacts,
} from './facts';

/** One item, to read. What can be done with it is in its bar. */
export function ItemSheet({
  kind,
  item,
  members,
  menu,
  onClose,
  onEdit,
  onToggle,
  onVisit,
  onDownload,
}: {
  kind: string;
  item: WorkspaceItem;
  members: Workspace['members'];
  menu: MenuItem[];
  onClose: () => void;
  /** Missing when this member may not change the item. */
  onEdit?: () => void;
  onToggle?: () => void;
  onVisit: (url: string) => void;
  onDownload: () => void;
}) {
  const c = usePalette();
  const icon = (name: IconName) => <Icon name={name} color={c.muted} />;
  const value = (name: string) => String(item.values[name] ?? '').trim();
  const body = value('body');
  const reading = body ? <AppText selectable>{body}</AppText> : null;

  const content = () => {
    switch (kind) {
      case 'tasks': {
        const person = assignee(item, members);
        const due = value('dueAt');
        return (
          <>
            {value('description') ? (
              <AppText selectable>{value('description')}</AppText>
            ) : null}
            <ListGroup>
              <ListRow
                leading={icon('tasks')}
                title={optionLabel(value('status') || 'TODO')}
                detail={t('Status')}
              />
              {due ? (
                <ListRow
                  leading={icon('clock')}
                  title={fullWhen(due)}
                  detail={isOverdue(item, new Date()) ? t('Overdue') : t('Due date')}
                  detailTone={isOverdue(item, new Date()) ? 'danger' : 'muted'}
                />
              ) : null}
              {value('priority') ? (
                <ListRow
                  leading={icon('sliders')}
                  title={optionLabel(value('priority'))}
                  detail={t('Priority')}
                />
              ) : null}
              <ListRow
                leading={person ? <Avatar name={person} size={28} /> : icon('people')}
                title={person || t('Unassigned')}
                detail={person ? t('Assigned to') : undefined}
              />
            </ListGroup>
            {onToggle ? (
              <Button
                variant={isDone(item) ? 'tonal' : 'primary'}
                icon={isDone(item) ? undefined : 'check'}
                testID="task-toggle"
                onPress={onToggle}
              >
                {isDone(item) ? t('Mark as to do') : t('Mark as completed')}
              </Button>
            ) : null}
          </>
        );
      }
      case 'contacts':
        return (
          <>
            <AppText role="secondary" tone="muted">
              {[item.values.isEmergency === true && t('Emergency contact'), value('category')]
                .filter(Boolean)
                .join(' · ')}
            </AppText>
            <ListGroup>
              {contactFacts(item).map(fact => (
                <ListRow
                  key={fact.icon}
                  leading={icon(fact.icon)}
                  title={fact.value}
                  detail={fact.label}
                  onPress={fact.url ? () => onVisit(fact.url!) : undefined}
                />
              ))}
            </ListGroup>
            {value('notes') ? (
              <>
                <SectionHeader title={t('Notes')} />
                <AppText selectable>{value('notes')}</AppText>
              </>
            ) : null}
          </>
        );
      case 'recipes': {
        const facts = recipeFacts(item);
        const ingredients = value('ingredients')
          .split('\n')
          .map(line => line.trim())
          .filter(Boolean);
        return (
          <>
            {facts ? (
              <AppText role="secondary" tone="muted">
                {facts}
              </AppText>
            ) : null}
            {ingredients.length ? (
              <View style={{ gap: space.sm }}>
                <SectionHeader title={t('Ingredients')} />
                {ingredients.map((line, index) => (
                  <View key={index} style={{ flexDirection: 'row', gap: space.sm }}>
                    <AppText tone="muted" accessibilityElementsHidden importantForAccessibility="no">
                      •
                    </AppText>
                    <AppText selectable style={{ flex: 1 }}>
                      {line}
                    </AppText>
                  </View>
                ))}
              </View>
            ) : null}
            {body ? (
              <View style={{ gap: space.sm }}>
                <SectionHeader title={t('Instructions')} />
                {reading}
              </View>
            ) : null}
          </>
        );
      }
      case 'files': {
        const { mime, size } = fileFacts(item);
        const type = fileType(mime);
        return (
          <>
            <ListGroup>
              <ListRow
                leading={icon(type.icon)}
                title={mime ? type.label : t('File')}
                detail={size || undefined}
              />
              <ListRow
                leading={icon('files')}
                title={value('folder') || t('All files')}
                detail={t('Folder')}
              />
            </ListGroup>
            {item.url ? (
              <Button icon="download" onPress={onDownload}>
                {t('Download file')}
              </Button>
            ) : null}
          </>
        );
      }
      case 'memories': {
        const film = !!item.mediaType?.startsWith('video/');
        return (
          <>
            {memoryFacts(item) ? (
              <AppText role="secondary" tone="muted">
                {memoryFacts(item)}
              </AppText>
            ) : null}
            {item.url ? (
              <Button icon={film ? 'play' : 'download'} onPress={onDownload}>
                {film ? t('Play video') : t('Download file')}
              </Button>
            ) : null}
          </>
        );
      }
      default: {
        const facts = kind === 'announcements' ? announcementFacts(item) : '';
        return (
          <>
            {kind === 'personal' ? <OnlyYou /> : null}
            {facts ? (
              <AppText role="secondary" tone="muted">
                {facts}
              </AppText>
            ) : null}
            {reading}
          </>
        );
      }
    }
  };
  return (
    <BottomSheet
      title={item.title}
      closeLabel={t('Close')}
      onClose={onClose}
      actions={
        <>
          {onEdit ? (
            <IconButton icon="pencil" label={t('Edit')} testID="item-edit" onPress={onEdit} />
          ) : null}
          <OverflowMenu title={item.title} items={menu} testID="item-more" />
        </>
      }
    >
      {content()}
    </BottomSheet>
  );
}

export const memoryFacts = (item: WorkspaceItem) =>
  [
    item.values.takenAt && shortDay(`${item.values.takenAt}T12:00:00`),
    item.values.album,
  ]
    .filter(Boolean)
    .join(' · ');

export function OnlyYou() {
  const c = usePalette();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <Icon name="lock" color={c.muted} />
      <AppText role="secondary" tone="muted" style={{ flex: 1 }}>
        {t('Only you can see these notes.')}
      </AppText>
    </View>
  );
}
