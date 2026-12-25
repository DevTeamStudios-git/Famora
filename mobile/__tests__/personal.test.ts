import { clockProblems, ringWords, type ClockState } from '../src/clock/native';
import { nextRing, readAlarm } from '../src/clock/common';
import { setLocale } from '../src/i18n';
import {
  sameJson,
  type LocalRecord,
  type RecordData,
  type RemoteRecord,
  type SyncRequest,
  type SyncResponse,
} from '../src/personal/common/records';
import type { Disk, Write } from '../src/personal/native';
import { PhoneStore, type Edit } from '../src/personal/store';

/** ToolDatabase.kt in a few lines, with a moment between reading and writing. */
function fakeDisk() {
  const rows = new Map<string, LocalRecord>();
  let cursor = 0;
  let tell = () => {};
  const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const hooks = { beforeWrite: () => {} };
  const disk: Disk = {
    list: async (tool, kind) => copy([...rows.values()].filter(row => row.tool === tool && row.kind === kind && row.data)),
    find: async ids => copy(ids.flatMap(id => rows.get(id) ?? [])),
    waiting: async limit => {
      const dirty = [...rows.values()].filter(row => row.dirty);
      return copy({ rows: dirty.slice(0, limit), count: dirty.length, cursor });
    },
    write: async (next: Write[], to) => {
      hooks.beforeWrite();
      for (const { id, was } of next) {
        const now = rows.get(id);
        if (now?.rev !== was?.rev || now?.editedAt !== was?.editedAt) return false;
      }
      for (const { id, tool, kind, data, rev, base, dirty, editedAt } of next) {
        const row = { id, tool, kind, data, rev, base, dirty, editedAt };
        if (row.data || row.dirty) rows.set(row.id, copy(row));
        else rows.delete(id);
      }
      if (to !== undefined) cursor = to;
      return true;
    },
    watch: next => {
      tell = next;
      return () => {};
    },
  };
  return { disk, rows, hooks, tell: () => tell() };
}
function fakeServer() {
  const rows = new Map<string, RemoteRecord>();
  let rev = 0;
  const state = { online: true, loseAnswers: 0 };
  const send = async ({ since, changes }: SyncRequest): Promise<SyncResponse> => {
    if (!state.online) throw new Error('offline');
    const accepted: SyncResponse['accepted'] = [];
    const conflicts: string[] = [];
    for (const { base, ...change } of changes) {
      const row = rows.get(change.id);
      if (row && row.rev !== base) {
        if (row.editedAt === change.editedAt && sameJson(row.data, change.data)) accepted.push({ id: change.id, rev: row.rev });
        else conflicts.push(change.id);
        continue;
      }
      rows.set(change.id, { ...change, rev: ++rev });
      accepted.push({ id: change.id, rev });
    }
    if (state.loseAnswers-- > 0) throw new Error('offline');
    const records = [...rows.values()].filter(row => row.rev > since || conflicts.includes(row.id));
    return JSON.parse(JSON.stringify({ accepted, records, cursor: rev, more: false }));
  };
  return { send, rows, state };
}
const change = (id: string, data: RecordData | null): Edit => ({
  id,
  tool: 'clock',
  kind: 'alarm',
  change: old => (data ? { ...old, ...data } : null),
});
const alarms = async (store: PhoneStore) => (await store.list('clock', 'alarm')).map(row => row.data);
const phone = (server: ReturnType<typeof fakeServer>, refuses?: (error: unknown) => boolean) => {
  const memory = fakeDisk();
  return { ...memory, store: new PhoneStore(memory.disk, server.send, refuses) };
};

describe('personal tools on the phone', () => {
  it('works without a connection and sends everything later', async () => {
    const server = fakeServer();
    server.state.online = false;
    const { store } = phone(server);
    await store.edit([change('a', { label: 'Up' })]);
    await store.sync();
    expect(await alarms(store)).toEqual([{ label: 'Up' }]);
    expect(store.status).toEqual({ sync: 'offline', pending: 1 });
    server.state.online = true;
    await store.sync();
    expect(store.status).toEqual({ sync: 'idle', pending: 0 });
    expect(server.rows.get('a')?.data).toEqual({ label: 'Up' });
  });

  it('joins changes made on two devices, and never lets a deletion win', async () => {
    const server = fakeServer();
    const [one, two] = [phone(server).store, phone(server).store];
    await one.edit([change('a', { label: 'Up', hour: 7 }), change('b', { label: 'Out' })]);
    await one.sync();
    await two.sync();
    server.state.online = false;
    await one.edit([change('a', { hour: 8 }), change('b', { label: 'Run' })]);
    await two.edit([change('a', { label: 'Early' }), change('b', null)]);
    await Promise.all([one.sync(), two.sync()]);
    server.state.online = true;
    for (const store of [one, two, one, two]) await store.sync();
    for (const store of [one, two])
      expect(new Set((await alarms(store)).map(data => JSON.stringify(Object.entries(data!).sort())))).toEqual(
        new Set([JSON.stringify([['hour', 8], ['label', 'Early']]), JSON.stringify([['label', 'Run']])]),
      );
  });

  it('does not send twice what the server already took', async () => {
    const server = fakeServer();
    const { store } = phone(server);
    server.state.loseAnswers = 1;
    await store.edit([change('a', { label: 'Up' })]);
    await store.sync();
    await store.sync();
    expect(store.status).toEqual({ sync: 'idle', pending: 0 });
    expect(server.rows.get('a')?.rev).toBe(1);
  });

  it('keeps what the lock screen changed at the same moment', async () => {
    const server = fakeServer();
    const { store, rows, hooks, tell } = phone(server);
    await store.edit([change('a', { label: 'Tea', endsAt: 5 })]);
    await store.sync();
    let once = true;
    hooks.beforeWrite = () => {
      if (!once) return;
      once = false;
      const row = rows.get('a')!;
      rows.set('a', { ...row, base: row.data, data: { ...row.data, endsAt: null }, dirty: 1, editedAt: row.editedAt + 1 });
      tell();
    };
    await store.edit([change('a', { label: 'Coffee' })]);
    await store.sync();
    expect(server.rows.get('a')?.data).toEqual({ label: 'Coffee', endsAt: null });
  });

  it('refuses what the server would refuse, and tells an answer from silence', async () => {
    const server = fakeServer();
    const { store } = phone(server, () => true);
    await expect(store.edit([change('a', { label: 'x'.repeat(70_000) })])).rejects.toThrow('too large');
    await expect(store.edit([change('a', { label: '\u0000' })])).rejects.toThrow('too large');
    server.state.online = false;
    await store.sync();
    expect(store.status).toEqual({ sync: 'error', pending: 0 });
  });
});

describe('the alarm clock on the phone', () => {
  const fine: ClockState = { notifications: true, channel: true, exact: true, fullScreen: true, volume: 5, hours24: true };
  it('says what is in the way of an alarm, and nothing when all is well', () => {
    expect(clockProblems(fine)).toEqual([]);
    const settings = (over: Partial<ClockState>) => clockProblems({ ...fine, ...over }).map(problem => problem.setting);
    expect(settings({ exact: false, volume: 0 })).toEqual(['exact', 'volume']);
    // One thing at a time: the rest follows from notifications being off.
    expect(settings({ notifications: false, channel: false, fullScreen: false })).toEqual(['notifications']);
    expect(settings({ fullScreen: false })).toEqual(['fullScreen']);
  });
  it('hands over its words in the language of the member', () => {
    setLocale('fr');
    expect(ringWords()).toMatchObject({ stop: 'Arrêter', snooze: 'Rappeler dans {minutes} min' });
    setLocale('en');
    expect(Object.values(ringWords()).every(Boolean)).toBe(true);
  });
  it('knows the same rules as the web', () => {
    const alarm = readAlarm({ hour: 7, minute: 0, repeat: 'weekdays', on: true })!;
    expect(nextRing(alarm, Date.parse('2026-12-25T06:00:00Z'), 'Europe/Paris')).toBe(Date.parse('2026-12-28T06:00:00Z'));
  });
});
