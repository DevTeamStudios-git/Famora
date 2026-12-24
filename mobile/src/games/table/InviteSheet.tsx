import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useClient } from '../../client';
import { AppText, BottomSheet, Button, Skeleton } from '../../components';
import { t } from '../../i18n';
import type { Invitee } from '../../table';
import { space } from '../../theme';
import { Face } from './seats';
import type { TableControls } from './useTable';

/** Family members the host may ask, one tap each. */
export function InviteSheet({ table, onClose }: { table: TableControls; onClose: () => void }) {
  const { api } = useClient();
  const { tableId, stateVersion } = table.view;
  const [people, setPeople] = useState<Invitee[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    api<{ items: Invitee[] }>(`games/invitees/${encodeURIComponent(tableId)}`)
      .then(result => {
        if (stale) return;
        setPeople(result.items);
        setError(null);
      })
      .catch(problem => {
        if (!stale) setError(problem instanceof Error ? problem.message : String(problem));
      });
    return () => {
      stale = true;
    };
  }, [api, tableId, stateVersion]);

  const invite = async (person: Invitee) => {
    if (await table.act('invite', { memberIds: [person.memberId] }))
      setPeople(all => all?.map(other => (other === person ? { ...other, state: 'INVITED' } : other)) ?? null);
  };

  return (
    <BottomSheet title={t('Invite family')} onClose={onClose}>
      <AppText role="secondary" tone="muted">
        {t('They get a notification with a link to this table.')}
      </AppText>
      {error ? (
        <AppText accessibilityRole="alert" tone="danger">
          {error}
        </AppText>
      ) : null}
      {!people && !error ? <Skeleton rows={3} /> : null}
      {people && !people.length ? (
        <AppText tone="muted">{t('Nobody else in your family can play yet.')}</AppText>
      ) : null}
      {people?.map(person => (
        <View key={person.memberId} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Face name={person.name} avatar={person.avatar} imageUrl={person.imageUrl} />
          <AppText numberOfLines={1} style={{ flex: 1 }}>
            {person.name}
          </AppText>
          {person.state === 'FREE' ? (
            <Button
              variant="tonal"
              testID={`invite-${person.memberId}`}
              accessibilityLabel={t('Invite {name}', { name: person.name })}
              disabled={table.busy}
              onPress={() => void invite(person)}
            >
              {t('Invite')}
            </Button>
          ) : (
            <AppText role="secondary" tone="muted" style={{ paddingVertical: space.md }}>
              {person.state === 'SEATED' ? t('At the table') : t('Invited')}
            </AppText>
          )}
        </View>
      ))}
    </BottomSheet>
  );
}
