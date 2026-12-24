import React from 'react';
import { Alert, Linking, Text } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { setLocale } from '../src/i18n';
import { copyText, download, openFile, pickFiles, readTextFile } from '../src/native';
import { DeletedScreen } from '../src/shared/DeletedScreen';
import { Markdown } from '../src/shared/Markdown';
import { PostScreen } from '../src/shared/PostScreen';
import { joinPages, SharedScreen } from '../src/shared/SharedScreen';
import type { SharedDetail, SharedPost } from '../src/shared/types';
import { fileProblem } from '../src/shared/upload';
import { CHARACTERS, LINES, sourceLines } from '../src/shared/Viewer';

const mockCache: Record<string, unknown> = {};
const mockResources: Record<string, unknown> = {};
const mockApi = jest.fn();
const mockAction = jest.fn();
const mockRefresh = jest.fn(async () => {});
const mockClient = {
  api: mockApi,
  server: 'https://famora.example',
  session: { permissions: ['shared.read', 'shared.post'] },
};
jest.mock('../src/client', () => ({
  useClient: () => mockClient,
  useAction: () => mockAction,
  getCached: (path: string) => mockCache[path],
  setCached: (path: string, value: unknown) => {
    mockCache[path] = value;
  },
  useResource: (path: string) => ({
    data: mockResources[path],
    loading: false,
    error: '',
    refresh: mockRefresh,
  }),
}));
jest.mock('../src/native', () => ({
  pickFiles: jest.fn(),
  download: jest.fn(async () => 1),
  openFile: jest.fn(async () => {}),
  readTextFile: jest.fn(),
  copyText: jest.fn(async () => {}),
}));
jest.mock('react-native-webview', () => {
  const R = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return { WebView: R.forwardRef((props: object, _ref: unknown) => R.createElement(View, { ...props, testID: 'webview' })) };
});
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

const post = (id: string, more: Partial<SharedPost> = {}): SharedPost => ({
  id,
  type: 'DOCUMENT',
  title: `Post ${id}`,
  description: null,
  category: 'SCHOOL',
  tags: [],
  author: { name: 'Mom', avatarUrl: null },
  mine: false,
  createdAt: '2026-12-01T12:00:00.000Z',
  restricted: false,
  pinned: false,
  link: null,
  file: { name: 'plan.pdf', ext: 'pdf', size: 2048 },
  preview: {},
  imageUrl: null,
  can: { edit: false, delete: false, pin: false, download: true },
  ...more,
});
const detail = (more: Partial<SharedDetail> = {}): SharedDetail => ({
  ...post('p1'),
  allowDownload: true,
  audience: null,
  versions: [],
  ...more,
});

/** Stands in for XMLHttpRequest: each upload waits for the test to finish it. */
class Upload {
  static all: Upload[] = [];
  upload: { onprogress?: (event: object) => void } = {};
  headers: Record<string, string> = {};
  status = 0;
  method = '';
  url = '';
  body: unknown;
  aborted = false;
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  onloadend?: () => void;
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: unknown) {
    this.body = body;
    Upload.all.push(this);
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
    this.onloadend?.();
  }
  finish(status = 200) {
    this.status = status;
    this.onload?.();
    this.onloadend?.();
  }
}
const realRequest = globalThis.XMLHttpRequest;

let view: ReactTestRenderer.ReactTestRenderer;
const open = (element: React.ReactElement) =>
  act(async () => {
    view = ReactTestRenderer.create(element);
  });
const byId = (testID: string) =>
  view.root.findAll(node => node.props.testID === testID && (node.props.onPress || node.props.onChange || node.props.onChangeText))[0];
const press = (testID: string) => act(async () => byId(testID).props.onPress());
const text = (node: unknown): string =>
  typeof node === 'string'
    ? node
    : Array.isArray(node)
    ? node.map(text).join('')
    : node && typeof node === 'object' && 'children' in node
    ? text((node as { children: unknown }).children)
    : '';
const screen = () => text(view.toJSON());
const route = () => ({ name: 'shared' });
const navigate = jest.fn();
const calls = (name: string) => mockAction.mock.calls.filter(call => call[0] === name);

beforeEach(() => {
  setLocale('en');
  jest.clearAllMocks();
  for (const store of [mockCache, mockResources]) for (const key of Object.keys(store)) delete store[key];
  mockClient.session.permissions = ['shared.read', 'shared.post'];
  mockResources['shared/people'] = { items: [{ id: 'm2', name: 'Dad', avatarUrl: null }] };
  mockApi.mockResolvedValue({ items: [post('a')], page: 1, hasMore: false });
  Upload.all = [];
  globalThis.XMLHttpRequest = Upload as never;
});
afterEach(async () => {
  await act(async () => view?.unmount());
  globalThis.XMLHttpRequest = realRequest;
});

describe('the list', () => {
  test('asks the server for the chosen type, category, order and search', async () => {
    await open(<SharedScreen route={route()} query="" navigate={navigate} />);
    expect(mockApi).toHaveBeenLastCalledWith('shared?sort=newest&page=1');
    await press('shared-type-CODE');
    expect(mockApi).toHaveBeenLastCalledWith('shared?type=CODE&sort=newest&page=1');
    await press('shared-a');
    expect(navigate).toHaveBeenCalledWith({ name: 'shared-post', id: 'a' });
  });

  test('adds pages without showing a post twice', async () => {
    mockApi.mockImplementation(async (path: string) =>
      path.endsWith('page=1')
        ? { items: [post('a'), post('b')], page: 1, hasMore: true }
        : { items: [post('b'), post('c')], page: 2, hasMore: false },
    );
    await open(<SharedScreen route={route()} query="" navigate={navigate} />);
    await press('shared-show-more');
    expect(screen()).toContain('Post c');
    expect(screen().split('Post b')).toHaveLength(2);
    expect(byId('shared-show-more')).toBeUndefined();
    expect(joinPages([[post('a')], [post('a', { title: 'New' })]])[0].title).toBe('New');
  });

  test('cards show notes without their marks, and code line by line', async () => {
    mockApi.mockResolvedValue({
      items: [
        post('n', { file: { name: 'a.md', ext: 'md', size: 9 }, preview: { excerpt: '# Plan\n\nBring *water*' } }),
        post('c', { type: 'CODE', file: { name: 'a.js', ext: 'js', size: 9 }, preview: { excerpt: '# one\ntwo' } }),
      ],
      page: 1,
      hasMore: false,
    });
    await open(<SharedScreen route={route()} query="" navigate={navigate} />);
    expect(screen()).toContain('PlanBring water');
    expect(screen()).not.toContain('# Plan');
    const code = view.root.findAll(node => node.type === Text && node.props.children === '# one')[0];
    expect(code.props).toMatchObject({ numberOfLines: 1, ellipsizeMode: 'clip' });
  });

  test('shows card shapes while the first posts load', async () => {
    mockApi.mockReturnValue(new Promise(() => {}));
    await open(<SharedScreen route={route()} query="" navigate={navigate} />);
    expect(view.root.findAllByProps({ accessibilityLabel: 'Loading…' }).length).toBeGreaterThan(0);
    expect(screen()).not.toContain('Nothing here');
  });

  test('says what failed, and keeps the posts it already had', async () => {
    mockApi.mockRejectedValueOnce(new Error('No connection.'));
    await open(<SharedScreen route={route()} query="" navigate={navigate} />);
    expect(screen()).toContain('No connection.');
    await act(async () => view.unmount());
    mockCache['shared?sort=newest'] = { items: [post('a')], pages: 1, hasMore: false };
    mockApi.mockRejectedValueOnce(new Error('No connection.'));
    await open(<SharedScreen route={route()} query="" navigate={navigate} />);
    expect(screen()).toContain('No connection.');
    expect(screen()).toContain('Post a');
  });

  test('is empty in two ways, and only offers sharing to those who may', async () => {
    mockApi.mockResolvedValue({ items: [], page: 1, hasMore: false });
    await open(<SharedScreen route={route()} query="" navigate={navigate} />);
    expect(screen()).toContain('Share the first document or link');
    expect(byId('shared-share')).toBeDefined();
    await press('shared-type-LINK');
    expect(screen()).toContain('Nothing found');
    await act(async () => view.unmount());
    mockClient.session.permissions = ['shared.read'];
    await open(<SharedScreen route={route()} query="" navigate={navigate} />);
    expect(byId('shared-share')).toBeUndefined();
    expect(screen()).not.toContain('Share the first document or link');
  });

  test("a post's menu holds only what the member may do", async () => {
    mockApi.mockResolvedValue({
      items: [
        post('a', { can: { edit: false, delete: false, pin: false, download: false } }),
        post('b', { can: { edit: true, delete: true, pin: true, download: true } }),
      ],
      page: 1,
      hasMore: false,
    });
    await open(<SharedScreen route={route()} query="" navigate={navigate} />);
    await press('shared-more-a');
    for (const id of ['download', 'edit', 'pin', 'delete']) expect(byId(`shared-${id}`)).toBeUndefined();
    await press('shared-copy');
    expect(copyText).toHaveBeenCalledWith('https://famora.example/shared/a');
    await press('shared-more-b');
    await press('shared-pin');
    expect(mockAction).toHaveBeenCalledWith('shared-pin', 'b', 'on');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await press('shared-more-b');
    await press('shared-delete');
    // Nothing happens before the member confirms.
    expect(calls('shared-delete')).toHaveLength(0);
    mockAction.mockResolvedValueOnce(undefined);
    await act(async () => alert.mock.calls[0][2]![1].onPress!());
    expect(mockAction).toHaveBeenCalledWith('shared-delete', 'b');
    alert.mockRestore();
  });
});

describe('sharing', () => {
  const file = (name: string, size = 100) => ({ uri: `file:///${name}`, name, size });
  const draft = (id: string, more = {}) => ({ draftId: id, type: 'DOCUMENT', title: `Title ${id}`, preview: {}, duplicate: null, ...more });
  const answer = () => {
    let next = 0;
    mockAction.mockImplementation(async (name: string, id: string, _value: string, data: { fileName?: string }) => {
      if (name === 'shared-upload') {
        const draftId = `d${++next}`;
        return { draftId, signedUrl: `https://store.example/${data.fileName}`, contentType: 'application/pdf' };
      }
      if (name === 'shared-check') return draft(id);
      return { id: 'new' };
    });
  };
  const share = async (files: object[]) => {
    (pickFiles as jest.Mock).mockResolvedValueOnce(files);
    await open(<SharedScreen route={route()} query="" navigate={navigate} />);
    await press('shared-share');
    await press('share-file');
  };
  const disabled = () => byId('form-save').props.disabled;

  test('refuses a wrong type, an oversized and an empty file before sending anything', () => {
    expect(fileProblem(file('a.exe'))).toContain('Use a PDF');
    expect(fileProblem(file('a.pdf', 11 * 1024 * 1024))).toContain('10 MB');
    expect(fileProblem(file('a.js', 3 * 1024 * 1024))).toContain('2 MB');
    expect(fileProblem({ uri: null, name: 'a.pdf', size: 1 })).toContain('10 MB');
    expect(fileProblem(file('a.pdf', 0))).toContain('empty');
    expect(fileProblem(file('Été.PDF'))).toBeNull();
  });

  test('uploads three at a time, keeps going past a bad file, then posts each one', async () => {
    answer();
    await share([file('1.pdf'), file('virus.exe'), file('2.pdf'), file('3.pdf'), file('4.pdf')]);
    expect(Upload.all.map(item => item.url)).toEqual(['1', '2', '3'].map(n => `https://store.example/${n}.pdf`));
    expect(Upload.all[0]).toMatchObject({
      method: 'PUT',
      body: { uri: 'file:///1.pdf' },
      headers: { 'Content-Type': 'application/pdf' },
    });
    await act(async () => Upload.all[0].upload.onprogress!({ loaded: 40, total: 100 }));
    expect(
      view.root.findAll(node => node.props.accessibilityValue?.now === 40).length,
    ).toBeGreaterThan(0);
    expect(disabled()).toBe(true);
    await act(async () => Upload.all[0].finish());
    expect(Upload.all).toHaveLength(4);
    await act(async () => Upload.all.slice(1).forEach(item => item.finish()));
    expect(disabled()).toBe(false);
    await act(async () => byId('share-title-0').props.onChangeText('My plan'));
    await press('form-save');
    const sent = calls('shared-publish').map(call => call[3]);
    expect(sent.map(data => data.draftId)).toEqual(['d1', 'd2', 'd3', 'd4']);
    expect(sent[0]).toMatchObject({ title: 'My plan', audience: 'FAMILY', allowDownload: true, notify: true });
    // The refused file is still there, with its reason.
    expect(byId('form-save')).toBeDefined();
    expect(screen()).toContain('virus.exe');
  });

  test('a failed upload can be tried again, and a canceled one is cleaned up', async () => {
    answer();
    await share([file('1.pdf'), file('2.pdf')]);
    await act(async () => Upload.all[0].finish(500));
    expect(calls('shared-cancel')).toEqual([['shared-cancel', 'd1']]);
    await press('share-retry-0');
    expect(Upload.all).toHaveLength(3);
    await press('share-remove-1');
    expect(Upload.all[1].aborted).toBe(true);
    expect(mockAction).toHaveBeenCalledWith('shared-cancel', 'd2');
    await act(async () => Upload.all[2].finish());
    expect(disabled()).toBe(false);
    // Taking a finished one out removes its file too.
    await press('share-remove-0');
    expect(mockAction).toHaveBeenCalledWith('shared-cancel', 'd3');
  });

  test('chosen people must be named, and a repeated link is only a warning', async () => {
    mockAction.mockImplementation(async (name: string) =>
      name === 'shared-link' ? draft('l1', { type: 'LINK', duplicate: { id: 'old', title: 'Old one' } }) : { id: 'new' },
    );
    await open(<SharedScreen route={route()} query="" navigate={navigate} />);
    await press('shared-share');
    await press('share-link');
    await act(async () => byId('shared-link-field').props.onChangeText(' https://example.com '));
    await press('shared-link-add');
    expect(mockAction).toHaveBeenCalledWith('shared-link', undefined, 'https://example.com');
    expect(screen()).toContain('Old one');
    // Links have no file to download.
    expect(byId('allow-download')).toBeUndefined();
    await press('audience-members');
    expect(disabled()).toBe(true);
    await act(async () => byId('person-m2').props.onChange(true));
    expect(disabled()).toBe(false);
    await press('form-save');
    expect(calls('shared-publish')[0][3]).toMatchObject({ audience: 'MEMBERS', memberIds: ['m2'], draftId: 'l1' });
    // Everything was shared, so the form closed.
    expect(byId('form-save')).toBeUndefined();
  });
});

describe('one post', () => {
  const show = async (value: SharedDetail, editing = false) => {
    mockResources['shared/post/p1'] = value;
    await open(<PostScreen id="p1" editing={editing} back={jest.fn()} />);
  };
  const address = { url: 'https://store.example/x', name: 'plan.pdf', mime: 'application/pdf', size: 1 };

  test("a PDF opens in the phone's viewer, and says so when there is none", async () => {
    mockAction.mockResolvedValue(address);
    await show(detail());
    await press('shared-view');
    expect(mockAction).toHaveBeenCalledWith('shared-file', 'p1', undefined, { mode: 'view', versionId: undefined });
    expect(openFile).toHaveBeenCalledWith(address.url, 'plan.pdf', 'application/pdf', 10 * 1024 * 1024);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    (openFile as jest.Mock).mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'NO_APP' }));
    await press('shared-view');
    expect(JSON.stringify(alert.mock.calls)).toContain('No app on this phone can open this file.');
    alert.mockRestore();
  });

  test('a Word file only downloads, unless the author turned that off', async () => {
    mockAction.mockResolvedValue({ ...address, name: 'a.docx' });
    const word = { file: { name: 'a.docx', ext: 'docx', size: 10 } };
    await show(detail(word));
    await press('shared-save');
    expect(mockAction).toHaveBeenCalledWith('shared-file', 'p1', undefined, { mode: 'download', versionId: undefined });
    expect(download).toHaveBeenCalledWith(address.url, 'a.docx', address.mime);
    await act(async () => view.unmount());
    await show(detail({ ...word, can: { edit: false, delete: false, pin: false, download: false } }));
    expect(byId('shared-save')).toBeUndefined();
    expect(screen()).toContain('The author turned off downloads for this file.');
  });

  test('code is shown with line numbers, wrapped and copied, never run', async () => {
    mockAction.mockResolvedValue(address);
    (readTextFile as jest.Mock).mockResolvedValue('<script>\nalert(1)\n</script>\n');
    await show(detail({ type: 'CODE', file: { name: 'a.html', ext: 'html', size: 10 } }));
    expect(screen()).toContain('1<script>2alert(1)3</script>');
    expect(view.root.findAll(node => node.props.testID === 'webview')).toHaveLength(0);
    await press('source-wrap');
    expect(byId('source-wrap').props.selected).toBe(true);
    await press('source-copy');
    expect(copyText).toHaveBeenCalledWith('<script>\nalert(1)\n</script>\n');
  });

  test('a file that cannot be read can be tried again', async () => {
    mockAction.mockResolvedValue(address);
    (readTextFile as jest.Mock).mockRejectedValueOnce(new Error('java.io')).mockResolvedValueOnce('hello');
    await show(detail({ file: { name: 'a.txt', ext: 'txt', size: 10 } }));
    expect(screen()).not.toContain('java.io');
    const retry = view.root.findAll(node => node.props.onPress && node.props.children === 'Try again')[0];
    await act(async () => retry.props.onPress());
    expect(screen()).toContain('hello');
  });

  test('a long file comes in parts', () => {
    const long = Array.from({ length: LINES + 5 }, (_, index) => `${index}`).join('\n');
    expect(sourceLines(long, 1)).toMatchObject({ lines: { length: LINES }, more: true });
    expect(sourceLines(long, 2)).toMatchObject({ lines: { length: LINES + 5 }, more: false });
    const minified = 'x'.repeat(CHARACTERS * 2);
    expect(sourceLines(minified, 1).lines[0]).toHaveLength(CHARACTERS);
    expect(sourceLines(minified, 2).more).toBe(false);
    expect(sourceLines('a\r\nb\n', 1).lines).toEqual(['a', 'b']);
  });

  test('a link shows where it goes before it opens, and warns without HTTPS', async () => {
    const visit = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    await show(
      detail({ type: 'LINK', file: null, link: { url: 'http://old.example/a', domain: 'old.example', secure: false } }),
    );
    expect(screen()).toContain('Not secure');
    expect(screen()).toContain('http://old.example/a');
    expect(visit).not.toHaveBeenCalled();
    await press('shared-visit');
    expect(visit).toHaveBeenCalledWith('http://old.example/a');
    visit.mockRestore();
  });

  test('a video plays in the app without starting by itself', async () => {
    await show(
      detail({
        type: 'LINK',
        file: null,
        link: { url: 'https://youtu.be/dQw4w9WgXcQ', domain: 'youtu.be', secure: true },
        preview: { youtubeId: 'dQw4w9WgXcQ' },
      }),
    );
    const web = view.root.findAll(node => node.props.testID === 'webview')[0];
    expect(web.props.source.html).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(web.props.source.html).not.toContain('autoplay=1');
  });

  test('editing sends every setting, and replacing a file takes effect at once', async () => {
    mockAction.mockImplementation(async (name: string) =>
      name === 'shared-upload'
        ? { draftId: 'd9', signedUrl: 'https://store.example/n', contentType: 'application/pdf' }
        : { draftId: 'd9' },
    );
    await show(
      detail({
        can: { edit: true, delete: true, pin: false, download: true },
        restricted: true,
        audience: [{ id: 'm2', name: 'Dad' }],
        tags: ['a', 'b'],
      }),
      true,
    );
    (pickFiles as jest.Mock).mockResolvedValueOnce([{ uri: 'file:///n.pdf', name: 'n.pdf', size: 5 }]);
    await press('shared-replace');
    expect(pickFiles).toHaveBeenCalledWith(false, 10 * 1024 * 1024);
    // Saving waits for the replacement.
    expect(byId('form-save').props.disabled).toBe(true);
    await act(async () => Upload.all[0].finish());
    expect(mockAction).toHaveBeenCalledWith('shared-replace', 'p1', 'd9');
    expect(screen()).toContain('File replaced.');
    await act(async () => byId('shared-title').props.onChangeText('Better'));
    await press('form-save');
    expect(calls('shared-update')[0]).toEqual([
      'shared-update',
      'p1',
      undefined,
      expect.objectContaining({ title: 'Better', audience: 'MEMBERS', memberIds: ['m2'], allowDownload: true }),
    ]);
    expect(byId('form-save')).toBeUndefined();
  });

  test('a post that cannot be edited never opens the form', async () => {
    await show(detail(), true);
    expect(byId('form-save')).toBeUndefined();
  });

  test('an earlier version downloads by its own id', async () => {
    mockAction.mockResolvedValue(address);
    await show(
      detail({
        versions: [
          { id: 'v1', uploadedAt: '2026-11-01T00:00:00Z', replacedAt: '2026-12-01T00:00:00Z', name: 'old.pdf', size: 1, canOpen: true },
          { id: 'v2', uploadedAt: '2026-11-01T00:00:00Z', replacedAt: '2026-12-01T00:00:00Z', name: 'secret.pdf', size: 1, canOpen: false },
        ],
      }),
    );
    await press('version-v1');
    expect(mockAction).toHaveBeenCalledWith('shared-file', 'p1', undefined, { mode: 'download', versionId: 'v1' });
    expect(byId('version-v2')).toBeUndefined();
    expect(screen()).not.toContain('secret.pdf');
  });
});

test('Markdown becomes native text: links open outside, raw HTML stays text', async () => {
  const visit = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  await open(
    <Markdown source={'# Plan\n\n- [x] done\n\n[site](https://example.com) [bad](javascript:alert(1))\n\n<script>x()</script>\n\n|a|b|\n|-|-|\n|1|2|'} />,
  );
  expect(screen()).toContain('<script>x()</script>');
  const links = view.root.findAll(node => node.type === Text && node.props.accessibilityRole === 'link');
  expect(links).toHaveLength(1);
  await act(async () => links[0].props.onPress());
  expect(visit).toHaveBeenCalledWith('https://example.com/');
  visit.mockRestore();
});

test('recently deleted posts say who by role only, and come back', async () => {
  mockResources['shared/deleted'] = {
    items: [
      { id: 'x', type: 'LINK', title: 'Mine', deletedAt: '2026-12-01T00:00:00Z', byAdministrator: false, canRestore: true },
      { id: 'y', type: 'LINK', title: 'Other', deletedAt: '2026-12-01T00:00:00Z', byAdministrator: true, canRestore: false },
    ],
  };
  mockAction.mockResolvedValue(undefined);
  await open(<DeletedScreen />);
  expect(screen()).toContain('Removed by a family administrator');
  expect(byId('restore-y')).toBeUndefined();
  await press('restore-x');
  expect(mockAction).toHaveBeenCalledWith('shared-restore', 'x');
  expect(mockRefresh).toHaveBeenCalled();
});
