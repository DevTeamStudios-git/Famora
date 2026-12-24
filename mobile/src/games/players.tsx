import React, { useCallback, useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { useClient } from '../client';
import { AppText, BottomSheet, Button, Page, Skeleton, TextField } from '../components';
import { t } from '../i18n';
import { PLAYER_NAME_MAX, type BlockedPlayer } from '../table';
import { space } from '../theme';
import { notifyError } from '../ui';

/** Whether an answer means the host doesn't want this player here. */
export const isKeptOut = (reason?: string) => reason === 'REMOVED' || reason === 'BLOCKED';

/** Takes the place of a game its host took the player out of. */
export function KeptOut({ message, back }: { message: string; back: () => void }) {
  return (
    <Page>
      <View style={{ gap: space.lg, paddingVertical: space.xl }}>
        <AppText role="heading" accessibilityRole="alert" style={{ textAlign: 'center' }}>
          {message}
        </AppText>
        <Button onPress={back}>{t('Back to Playroom')}</Button>
      </View>
    </Page>
  );
}

export function NameField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  return (
    <TextField
      testID="player-name"
      label={t('Your name in this game')}
      placeholder={t('Your family name')}
      hint={t('Leave it empty to use your family name. The host can always see who you are.')}
      value={value}
      maxLength={PLAYER_NAME_MAX}
      autoCorrect={false}
      autoCapitalize="words"
      onChangeText={onChange}
    />
  );
}

/** A button for the waiting room that opens the same field. */
export function ChangeName({
  current,
  busy,
  onSave,
}: {
  current: string;
  busy: boolean;
  /** Resolves to whether the new name was accepted. */
  onSave: (name: string) => Promise<boolean>;
}) {
  const [name, setName] = useState<string | null>(null);
  return (
    <>
      <Button testID="change-name" variant="tonal" icon="pencil" onPress={() => setName(current)}>
        {t('Change my name')}
      </Button>
      {name !== null ? (
        <BottomSheet title={t('Change my name')} onClose={() => setName(null)}>
          <NameField value={name} onChange={setName} />
          <Button
            testID="save-name"
            disabled={busy}
            onPress={() => void onSave(name).then(saved => saved && setName(null))}
          >
            {t('Save name')}
          </Button>
        </BottomSheet>
      ) : null}
    </>
  );
}

function PersonRow({ name, detail, children }: { name: string; detail?: string; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs }}>
      <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 120 }}>
        <AppText numberOfLines={1}>{name}</AppText>
        {detail ? (
          <AppText role="secondary" tone="muted" numberOfLines={1}>
            {detail}
          </AppText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Everyone this host keeps out, with a way back in. */
function BlockedList({ reloadKey = 0 }: { reloadKey?: number }) {
  const { api, gameAction } = useClient();
  const [people, setPeople] = useState<BlockedPlayer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setPeople((await api<{ items: BlockedPlayer[] }>('games/blocked')).items);
      setError(null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const unblock = async (memberId: string) => {
    setBusy(true);
    try {
      setPeople((await gameAction<{ items: BlockedPlayer[] }>('game-player-unblock', memberId)).items);
    } catch (problem) {
      notifyError(problem);
    } finally {
      setBusy(false);
    }
  };

  if (error)
    return (
      <AppText accessibilityRole="alert" tone="danger">
        {error}
      </AppText>
    );
  if (!people) return <Skeleton rows={1} />;
  if (!people.length) return <AppText tone="muted">{t("You haven't blocked anyone.")}</AppText>;
  return (
    <>
      {people.map(person => (
        <PersonRow key={person.memberId} name={person.name}>
          <Button
            variant="tonal"
            testID={`unblock-${person.memberId}`}
            accessibilityLabel={t('Unblock {name}', { name: person.name })}
            disabled={busy}
            onPress={() => void unblock(person.memberId)}
          >
            {t('Unblock')}
          </Button>
        </PersonRow>
      ))}
    </>
  );
}

export function BlockedPlayersSheet({ onClose }: { onClose: () => void }) {
  return (
    <BottomSheet title={t('Blocked players')} onClose={onClose}>
      <AppText role="secondary" tone="muted">
        {t("They can't join or watch the games you host.")}
      </AppText>
      <BlockedList />
    </BottomSheet>
  );
}

export type ManagedPlayer = { id: string; name: string; realName: string };

/** The host's own list: who is who, taking someone out, and blocking them. */
export function ManagePlayers({
  players,
  removed = [],
  over = false,
  busy,
  warning,
  onRemove,
  onRestore,
}: {
  players: ManagedPlayer[];
  /** People taken out who may be let back in. */
  removed?: { id: string; name: string }[];
  /** The game has ended: there is nothing left to be taken out of. */
  over?: boolean;
  busy: boolean;
  /** What taking someone out does to a running game. */
  warning?: string;
  /** Resolves to whether it worked. */
  onRemove: (id: string, block: boolean) => Promise<boolean>;
  onRestore?: (id: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [blocks, setBlocks] = useState(0);
  const hidden = players.some(player => player.realName !== player.name);

  const ask = ({ id, name }: ManagedPlayer, block: boolean) =>
    Alert.alert(
      block
        ? t("Block {name}? They leave this game and can't join or watch any game you host.", { name })
        : t('Take {name} out of this game?', { name }),
      warning,
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: block ? t('Block') : t('Take out'),
          style: 'destructive',
          onPress: () =>
            void onRemove(id, block).then(done => {
              if (done && block) setBlocks(count => count + 1);
            }),
        },
      ],
    );

  return (
    <>
      <Button
        testID="manage-players"
        variant="tonal"
        icon="people"
        onPress={() => {
          // Hidden again by default: other people may be looking.
          setRevealed(false);
          setOpen(true);
        }}
      >
        {t('Manage players')}
      </Button>
      {open ? (
        <BottomSheet title={t('Manage players')} onClose={() => setOpen(false)}>
          <AppText role="secondary" tone="muted">
            {t('Only you see this list.')}
          </AppText>
          {hidden ? (
            <Button testID="show-names" variant="tonal" onPress={() => setRevealed(!revealed)}>
              {revealed ? t('Hide real names') : t('Show real names')}
            </Button>
          ) : null}
          {players.length ? null : <AppText tone="muted">{t('Nobody else is in this game yet.')}</AppText>}
          {players.map(player => (
            <PersonRow
              key={player.id}
              name={player.name}
              detail={revealed && player.realName !== player.name ? player.realName : undefined}
            >
              {over ? null : (
                <Button
                  variant="text"
                  testID={`take-out-${player.id}`}
                  accessibilityLabel={t('Take {name} out', { name: player.name })}
                  disabled={busy}
                  onPress={() => ask(player, false)}
                >
                  {t('Take out')}
                </Button>
              )}
              <Button
                variant="destructiveText"
                testID={`block-${player.id}`}
                accessibilityLabel={t('Block {name}', { name: player.name })}
                disabled={busy}
                onPress={() => ask(player, true)}
              >
                {t('Block')}
              </Button>
            </PersonRow>
          ))}
          {removed.length && onRestore && !over ? (
            <>
              <AppText role="heading">{t('Taken out of this game')}</AppText>
              {removed.map(person => (
                <PersonRow key={person.id} name={person.name}>
                  <Button
                    variant="tonal"
                    testID={`restore-${person.id}`}
                    accessibilityLabel={t('Let {name} back in', { name: person.name })}
                    disabled={busy}
                    onPress={() => void onRestore(person.id)}
                  >
                    {t('Let back in')}
                  </Button>
                </PersonRow>
              ))}
            </>
          ) : null}
          <AppText role="heading">{t('Blocked players')}</AppText>
          <BlockedList reloadKey={blocks} />
        </BottomSheet>
      ) : null}
    </>
  );
}
