import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Alert, Text } from 'react-native';
import { seek as mockSeek } from '../__mocks__/react-native-video';
import { DMScreen } from '../src/chat';
import { limitZoom } from '../src/components/useZoom';
import { FileViews } from '../src/conversation/FileViews';
import { PlayerHost, stop } from '../src/conversation/player';
import { refusal } from '../src/conversation/useOutgoingFiles';
import { setLocale } from '../src/i18n';
import { describeFile, download, onMobileData, openFile, pickFiles, readTextFile } from '../src/native';
import { putFile } from '../src/putFile';
import type { ChatAttachment } from '../src/types';

const mockAction = jest.fn();
const mockClient = {
  session: { memberId: 'me', user: { displayName: 'Alex' }, permissions: ['dms.send'], preferences: {} },
};
const mockRefresh = jest.fn(async () => {});
const mockDms = { conversations: [], members: [], messages: [] };
jest.mock('../src/client', () => ({
  useClient: () => mockClient,
  useAction: () => mockAction,
  getCached: () => undefined,
  setCached: jest.fn(),
  useResource: () => ({ loading: false, error: '', refresh: mockRefresh, data: mockDms }),
}));
jest.mock('../src/native', () => ({
  describeFile: jest.fn(),
  download: jest.fn(),
  onMobileData: jest.fn(),
  openFile: jest.fn(),
  pickFiles: jest.fn(),
  readTextFile: jest.fn(),
  startRecording: jest.fn(),
  stopRecording: jest.fn(),
}));
jest.mock('../src/putFile', () => ({ ...jest.requireActual('../src/putFile'), putFile: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  SafeAreaView: jest.requireActual('react-native').View,
}));

let view: ReactTestRenderer.ReactTestRenderer;
const render = (element: React.ReactElement) =>
  act(async () => {
    view = ReactTestRenderer.create(element);
  });
// What each text says, with the pieces inside it.
const read = (node: ReactTestRenderer.ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(read).join('');
const texts = () => view.root.findAllByType(Text).map(read);
const find = (props: object) =>
  view.root.findAll(node => Object.entries(props).every(([key, value]) => node.props?.[key] === value))[0];
const pressRetry = () =>
  act(async () => view.root.findAll(node => String(node.props?.testID).endsWith('-retry'))[0].props.onPress());
const press = (props: object) => act(async () => find(props).props.onPress());
const fire = (event: string, value: object = {}, testID = 'player') =>
  act(async () => find({ testID }).props[event](value));
const file = (id: string, mimeType: string, more: Partial<ChatAttachment> = {}): ChatAttachment => ({
  id,
  mimeType,
  fileName: `${id}.bin`,
  size: 2048,
  url: `https://files.example/${id}`,
  ...more,
});
const MB = 1024 * 1024;

beforeEach(() => {
  setLocale('en');
  jest.clearAllMocks();
  mockAction.mockReset().mockResolvedValue({ url: 'https://files.example/fresh', posterUrl: null });
  jest.mocked(describeFile).mockResolvedValue({});
  jest.mocked(onMobileData).mockResolvedValue(false);
  jest.mocked(putFile).mockReset().mockResolvedValue(undefined);
});
afterEach(async () => {
  await act(async () => {
    stop();
    view?.unmount();
  });
});

describe('sounds', () => {
  const two = [file('one', 'audio/mpeg', { fileName: 'song.mp3', durationMs: 65000 }), file('two', 'audio/flac')];
  const show = () =>
    render(
      <>
        <PlayerHost />
        <FileViews files={two} />
      </>,
    );

  test('a sound file shows its name, and is not called a voice message', async () => {
    await show();
    expect(texts()).toEqual(expect.arrayContaining(['song.mp3', '1:05']));
    expect(texts()).not.toContain('Voice message');
    expect(find({ testID: 'player' })).toBeUndefined(); // nothing plays by itself
  });

  test('only one plays at a time, at the chosen speed', async () => {
    await show();
    await press({ testID: 'play-one' });
    expect(find({ testID: 'player' }).props).toMatchObject({ paused: false, source: { uri: two[0].url } });
    await press({ testID: 'player-speed' });
    expect(find({ testID: 'player' }).props.rate).toBe(1.5);
    await press({ testID: 'play-two' });
    expect(find({ testID: 'player' }).props).toMatchObject({ paused: false, rate: 1.5, source: { uri: two[1].url } });
    expect(find({ testID: 'play-one' }).props.label).toBe('Play song.mp3');
    await press({ testID: 'play-two' });
    expect(find({ testID: 'player' }).props.paused).toBe(true);
    await press({ testID: 'player-speed' });
    await press({ testID: 'player-speed' });
  });

  test('an expired address is renewed and the sound goes on where it was', async () => {
    await show();
    await press({ testID: 'play-one' });
    await fire('onLoad', { duration: 65 });
    await fire('onProgress', { currentTime: 20 });
    await fire('onError');
    expect(mockAction).toHaveBeenCalledWith('file-open', 'one');
    expect(find({ testID: 'player' }).props).toMatchObject({ paused: false, source: { uri: 'https://files.example/fresh' } });
    await fire('onLoad', { duration: 65 });
    expect(mockSeek).toHaveBeenLastCalledWith(20);
  });

  test('a sound the phone cannot play says so and offers the download', async () => {
    await show();
    await press({ testID: 'play-one' });
    await fire('onError');
    await fire('onError');
    expect(texts()).toContain("This phone can't play or show this file. You can still download it.");
    await press({ icon: 'download', variant: 'tonal' });
    expect(mockAction).toHaveBeenLastCalledWith('file-open', 'one', 'download');
    expect(download).toHaveBeenCalledWith('https://files.example/fresh', 'song.mp3', 'audio/mpeg');
  });

  test('a file that can no longer be opened offers another try', async () => {
    mockAction.mockRejectedValue(new Error('gone'));
    await show();
    await press({ testID: 'play-one' });
    await fire('onError');
    expect(texts()).toEqual(expect.arrayContaining(['The file could not be opened. Please try again.', 'Try again']));
  });
});

test('a voice message keeps its name', async () => {
  await render(<FileViews files={[file('v', 'audio/mp4')]} voiceSeconds={3} />);
  expect(find({ testID: 'play-v' }).props.label).toBe('Play Voice message');
  expect(texts()).toContain('0:03');
  expect(texts()).not.toContain('v.bin');
});

test('pictures open full screen and swipe to the next', async () => {
  await render(<FileViews files={[file('a', 'image/png'), file('b', 'image/jpeg')]} />);
  await press({ testID: 'image-a' });
  expect(texts()).toEqual(expect.arrayContaining(['a.bin', '1 of 2']));
  await act(async () => find({ position: '1 of 2' }).props.onSwipe(1));
  expect(texts()).toEqual(expect.arrayContaining(['b.bin', '2 of 2']));
  await act(async () => find({ position: '2 of 2' }).props.onSwipe(1));
  expect(texts()).toContain('2 of 2');
});

test('a video only plays when asked, and stays closed until then', async () => {
  await render(<FileViews files={[file('clip', 'video/mp4', { durationMs: 3000 })]} />);
  expect(find({ testID: 'video' })).toBeUndefined();
  expect(texts()).toContain('0:03');
  await press({ testID: 'play-clip' });
  expect(find({ testID: 'video' }).props.source).toEqual({ uri: 'https://files.example/clip' });
});

test('documents show what is in them and open the right way', async () => {
  jest.mocked(readTextFile).mockResolvedValue('# Packing\n\n<img src=x>');
  await render(
    <FileViews
      files={[
        file('pdf', 'application/pdf', { pages: 3 }),
        file('md', 'text/markdown', { excerpt: '# Packing' }),
        file('doc', 'application/msword', { fileName: 'letter.doc' }),
      ]}
    />,
  );
  expect(texts()).toEqual(expect.arrayContaining(['3 pages · 2 KB', '# Packing', 'DOC']));
  await press({ testID: 'open-pdf' });
  expect(openFile).toHaveBeenCalledWith('https://files.example/fresh', 'pdf.bin', 'application/pdf', expect.any(Number));
  await press({ testID: 'open-md' });
  expect(texts()).toEqual(expect.arrayContaining(['Packing']));
  expect(texts().some(text => text.includes('<img src=x>'))).toBe(true); // shown, never loaded
  await press({ testID: 'open-doc' });
  expect(download).toHaveBeenCalledWith('https://files.example/fresh', 'letter.doc', 'application/msword');
});

test('a preview shows the whole width of a page, whatever its shape', async () => {
  await render(<FileViews files={[file('pdf', 'application/pdf', { posterUrl: 'https://files.example/p.jpg' })]} />);
  const page = () => view.root.findAll(node => node.props?.source?.uri === 'https://files.example/p.jpg' && node.props.onLoad)[0].props;
  await act(async () => page().onLoad({ nativeEvent: { source: { width: 640, height: 480 } } }));
  expect(page().style.aspectRatio).toBeCloseTo(4 / 3);
});

test('a sound of unknown length does not claim to last 0:00', async () => {
  await render(<FileViews files={[file('old', 'audio/mpeg')]} />);
  expect(texts()).not.toContain('0:00');
});

test('files that cannot be sent are refused with a reason', () => {
  const chosen = (name: string, size: number, uri: string | null = 'file:///x') => ({ name, size, uri });
  expect(refusal(chosen('song.flac', 9 * MB))).toBeNull();
  expect(refusal(chosen('virus.exe', 10))).toContain('this type of file');
  expect(refusal(chosen('empty.txt', 0))).toContain('empty');
  expect(refusal(chosen('huge.mp4', 900 * MB, null))).toContain('MB');
});

describe('sending files in a private conversation', () => {
  const ticket = { path: 'f/chat/1/clip.mp4', uploadUrl: 'https://up.example/1', contentType: 'video/mp4', posterUrl: 'https://up.example/p' };
  const open = () => render(<DMScreen id="dm" navigate={() => {}} onTitle={() => {}} />);
  const choose = async (name: string, size: number) => {
    jest.mocked(pickFiles).mockResolvedValue([{ uri: 'file:///clip.mp4', name, size }]);
    await press({ icon: 'attach' });
  };
  beforeEach(() => {
    mockAction.mockImplementation(async (name: string) => (name === 'file-upload' ? ticket : {}));
  });

  test('goes straight to storage, past the old 4 MB limit, then with the message', async () => {
    jest.mocked(describeFile).mockResolvedValue({ durationMs: 3000, width: 640, height: 360, posterUri: 'file:///p.jpg' });
    await open();
    await choose('clip.mp4', 20 * MB);
    expect(putFile).toHaveBeenCalledWith(ticket.uploadUrl, 'file:///clip.mp4', 'video/mp4', expect.anything(), expect.any(Function));
    expect(putFile).toHaveBeenCalledWith(ticket.posterUrl, 'file:///p.jpg', 'image/jpeg', expect.anything());
    await press({ testID: 'send' });
    expect(mockAction).toHaveBeenCalledWith('chat-send', undefined, undefined, {
      body: '',
      conversationId: 'dm',
      attachments: [
        { path: ticket.path, fileName: 'clip.mp4', durationMs: 3000, width: 640, height: 360, pages: undefined, poster: true },
      ],
    });
  });

  test('asks before sending a large video on mobile data', async () => {
    jest.mocked(onMobileData).mockResolvedValue(true);
    await open();
    await choose('clip.mp4', 40 * MB);
    expect(putFile).not.toHaveBeenCalled();
    expect(find({ testID: 'send' }).props.disabled).toBe(true);
    await pressRetry();
    expect(putFile).toHaveBeenCalled();
    expect(find({ testID: 'send' }).props.disabled).toBe(false);
  });

  test('a failed upload can be tried again, and a removed one is cancelled', async () => {
    jest.mocked(putFile).mockRejectedValueOnce(new Error('No network'));
    await open();
    await choose('song.mp3', 9 * MB);
    expect(texts()).toContain('No network');
    expect(mockAction).toHaveBeenCalledWith('file-cancel', undefined, ticket.path);
    await pressRetry();
    expect(find({ testID: 'send' }).props.disabled).toBe(false);
    mockAction.mockClear();
    await press({ label: 'Remove song.mp3' });
    expect(mockAction).toHaveBeenCalledWith('file-cancel', undefined, ticket.path);
    expect(texts()).not.toContain('song.mp3');
  });

  test('says why a file was refused', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await open();
    await choose('setup.exe', 100);
    expect(JSON.stringify(alert.mock.calls)).toContain('setup.exe');
    expect(putFile).not.toHaveBeenCalled();
  });
});

test('zooming keeps the picture in sight', () => {
  expect(limitZoom({ scale: 0.5, x: 30, y: 30 }, 400, 800)).toEqual({ scale: 1, x: 0, y: 0 });
  expect(limitZoom({ scale: 9, x: 5000, y: -5000 }, 400, 800)).toEqual({ scale: 5, x: 800, y: -1600 });
});
