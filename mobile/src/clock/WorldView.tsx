import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { AppText, BottomSheet, Button, EmptyState, IconButton, ListRow, SearchField, useSnackbar } from '../components';
import { Icon } from '../icons';
import { t } from '../i18n';
import { usePhoneStore, useRecords } from '../personal/PersonalProvider';
import { radius, space, usePalette } from '../theme';
import { CITIES, FIRST_CITIES, cityId, deviceZone, findCities, readCity, zoneTime, type City } from './common';
import { useNow, type ClockFormat } from './format';

function aheadText(minutes: number) {
  if (!minutes) return t('Same time as here');
  const [hours, rest] = [Math.floor(Math.abs(minutes) / 60), Math.abs(minutes) % 60];
  const time = !hours ? t('{minutes} min', { minutes: rest }) : rest ? t('{hours} h {minutes} min', { hours, minutes: rest }) : t('{hours} h', { hours });
  return minutes > 0 ? t('{time} ahead', { time }) : t('{time} behind', { time });
}

export function WorldView({ format }: { format: ClockFormat }) {
  const c = usePalette();
  const store = usePhoneStore();
  const show = useSnackbar();
  const rows = useRecords('clock', 'city');
  const now = useNow();
  const home = deviceZone();
  const [query, setQuery] = useState<string | null>(null);
  const cities = useMemo(
    () => (rows ?? []).flatMap(({ id, data }) => { const city = readCity(data); return city ? [{ id, ...city }] : []; }).sort((a, b) => a.added - b.added || a.name.localeCompare(b.name)),
    [rows],
  );
  const failed = () => show({ message: t('Your change could not be saved on this device.') });
  const put = (id: string, data: City | null) => store!.edit([{ id, tool: 'clock', kind: 'city', change: () => data }]);
  const add = (name: string) => put(cityId(name), { name, zone: CITIES.find(([city]) => city === name)![1], added: Date.now() }).catch(failed);
  const remove = ({ id, ...city }: City & { id: string }) =>
    put(id, null).then(() => show({ message: t('{name} removed', { name: t(city.name) }), action: { label: t('Undo'), onPress: () => void put(id, city).catch(failed) } }), failed);
  const has = new Set(cities.map(city => city.id));
  const found = query === null ? [] : findCities(query, t);
  return (
    <View style={{ gap: space.md }}>
      <Button icon="plus" testID="city-add" onPress={() => setQuery('')}>{t('Add city')}</Button>
      {rows && !cities.length ? (
        <>
          <EmptyState icon="globe" title={t('World clock')} body={t('See what time it is elsewhere')} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm }}>
            {FIRST_CITIES.map(name => <Button key={name} variant="tonal" icon="plus" onPress={() => void add(name)}>{t(name)}</Button>)}
          </View>
        </>
      ) : null}
      {cities.map(city => {
        const there = zoneTime(now, city.zone, home);
        const day = there.dayShift === 0 ? t('Today') : there.dayShift > 0 ? t('Tomorrow') : t('Yesterday');
        const detail = `${day} · ${aheadText(there.ahead)}`;
        const time = format.wallTime(there.wall.hour, there.wall.minute);
        return (
          <View key={city.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, borderRadius: radius.card, paddingLeft: space.lg, paddingVertical: space.sm }}>
            <View accessible accessibilityLabel={[t(city.name), time, detail, there.daytime ? t('Day') : t('Night')].join(', ')} style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
              <Icon name={there.daytime ? 'sun' : 'moon'} color={c.primary} />
              <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 110 }}>
                <AppText style={{ fontWeight: '600' }}>{t(city.name)}</AppText>
                <AppText role="secondary" tone="muted">{detail}</AppText>
              </View>
              <AppText style={{ fontSize: 28, lineHeight: 34, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{time}</AppText>
            </View>
            <IconButton icon="trash" label={t('Remove {name}', { name: t(city.name) })} onPress={() => void remove(city)} />
          </View>
        );
      })}
      {query !== null ? (
        <BottomSheet title={t('Add city')} onClose={() => setQuery(null)}>
          <SearchField placeholder={t('Search cities')} value={query} onChangeText={setQuery} />
          <View style={{ marginHorizontal: -space.lg }}>
            {found.map(({ name, zone, title }) => {
              const there = has.has(cityId(name));
              const wall = zoneTime(now, zone, home).wall;
              return <ListRow key={name} title={title} trailing={there ? t('Added') : format.wallTime(wall.hour, wall.minute)} disabled={there} onPress={() => void add(name)} />;
            })}
          </View>
          {found.length ? null : <AppText tone="muted" accessibilityLiveRegion="polite">{t('No city matches your search.')}</AppText>}
        </BottomSheet>
      ) : null}
    </View>
  );
}
