/**
 * @format
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import {
  AppBar,
  Button,
  Chip,
  EmptyState,
  ErrorState,
  FAB,
  IconButton,
  ListGroup,
  ListRow,
  OverflowMenu,
  SearchField,
  SegmentedControl,
  Skeleton,
  SnackbarProvider,
  TextField,
  useSnackbar,
} from '../src/components';
import { TARGET } from '../src/theme';

jest.mock('../src/client', () => {
  const state = { session: null as unknown };
  return { state, useClient: () => state };
});
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));

let tree: ReactTestRenderer;
const render = (node: React.ReactElement) => {
  act(() => {
    tree = TestRenderer.create(node);
  });
  return tree.root;
};
afterEach(() => act(() => tree.unmount()));

/** The native view that takes the touch, by its accessible name. */
const control = (label: string) =>
  tree.root.findAll(
    node =>
      typeof node.type === 'string' &&
      node.props.accessibilityLabel === label &&
      node.props.onClick,
  )[0];
const press = (label: string) =>
  act(() => {
    tree.root
      .findAll(node => node.props.accessibilityLabel === label && node.props.onPress)[0]
      .props.onPress();
  });
const texts = () =>
  tree.root
    .findAllByType(Text)
    .map(node => node.props.children)
    .filter(child => typeof child === 'string');

test('every control is at least 48dp tall, also in compact density', () => {
  const theme = require('../src/client').state;
  const { AppTheme } = require('../src/theme');
  theme.session = { preferences: { appearance: { density: 'compact' } } };
  const nothing = () => {};
  render(
    <AppTheme>
      <Button onPress={nothing} accessibilityLabel="button">
        Save
      </Button>
      <IconButton icon="search" label="icon" onPress={nothing} />
      <Chip label="chip" onPress={nothing} />
      <FAB label="fab" onPress={nothing} />
      <ListRow title="row" onPress={nothing} />
      <SegmentedControl
        label="View"
        value="a"
        options={[
          { value: 'a', label: 'segment' },
          { value: 'b', label: 'other' },
        ]}
        onChange={nothing}
      />
    </AppTheme>,
  );
  for (const label of ['button', 'icon', 'chip', 'fab', 'row', 'segment']) {
    const style = StyleSheet.flatten(control(label).props.style);
    expect(style.minHeight ?? style.height).toBeGreaterThanOrEqual(TARGET);
  }
  theme.session = null;
});

test('the app bar shows a back arrow only on child screens', () => {
  const back = jest.fn();
  render(<AppBar title="Recipes" onBack={back} />);
  press('Back');
  expect(back).toHaveBeenCalled();
  act(() => tree.update(<AppBar title="Home" />));
  expect(control('Back')).toBeUndefined();
});

test('list groups put dividers only between the rows that show', () => {
  const root = render(
    <ListGroup>
      <ListRow title="One" detail="First" />
      {null}
      {false}
      <ListRow title="Two" trailing="3" />
    </ListGroup>,
  );
  const dividers = root.findAll(
    node => typeof node.type === 'string' && StyleSheet.flatten(node.props.style)?.height === 1,
  );
  expect(dividers).toHaveLength(1);
  const names = root
    .findAllByType(ListRow)
    .map(row => row.findAll(node => node.props.accessible)[0].props.accessibilityLabel);
  expect(names).toEqual(['One, First', 'Two, 3']);
});

test('segments report which one is selected and ignore a second tap', () => {
  const change = jest.fn();
  render(
    <SegmentedControl
      label="View"
      value="month"
      options={[
        { value: 'month', label: 'Month' },
        { value: 'list', label: 'List' },
      ]}
      onChange={change}
    />,
  );
  expect(control('Month').props.accessibilityState).toEqual({ selected: true });
  press('Month');
  expect(change).not.toHaveBeenCalled();
  press('List');
  expect(change).toHaveBeenCalledWith('list');
});

test('the overflow menu closes, then runs the action', () => {
  const remove = jest.fn();
  render(<OverflowMenu title="Milk" items={[{ label: 'Delete', danger: true, onPress: remove }]} />);
  press('More actions for Milk');
  press('Delete');
  expect(remove).toHaveBeenCalledTimes(1);
  expect(control('Delete')).toBeUndefined();
  act(() => tree.update(<OverflowMenu title="Milk" items={[]} />));
  expect(control('More actions for Milk')).toBeUndefined();
});

test('fields say what is wrong, and search can be cleared', () => {
  const change = jest.fn();
  render(
    <View>
      <TextField label="Title" value="" error="Add a title." onChangeText={change} />
      <SearchField value="cake" onChangeText={change} />
    </View>,
  );
  expect(texts()).toContain('Add a title.');
  press('Clear search');
  expect(change).toHaveBeenCalledWith('');
});

test('states offer their action, and loading is announced', () => {
  const add = jest.fn();
  const retry = jest.fn();
  const root = render(
    <View>
      <EmptyState action={{ label: 'Add a recipe', onPress: add }} />
      <ErrorState message="No connection" onRetry={retry} />
      <Skeleton />
    </View>,
  );
  for (const button of root.findAllByType(Button)) act(() => button.props.onPress());
  expect(add).toHaveBeenCalledTimes(1);
  expect(retry).toHaveBeenCalledTimes(1);
  expect(root.findAll(node => node.props.accessibilityRole === 'progressbar')).not.toHaveLength(0);
});

test('a snackbar can be undone, is replaced by the next, and leaves by itself', () => {
  jest.useFakeTimers();
  const undo = jest.fn();
  let show!: ReturnType<typeof useSnackbar>;
  const Probe = () => {
    show = useSnackbar();
    return null;
  };
  render(
    <SnackbarProvider>
      <Probe />
    </SnackbarProvider>,
  );
  act(() => show({ message: 'Task done', action: { label: 'Undo', onPress: undo } }));
  press('Undo');
  expect(undo).toHaveBeenCalled();
  expect(texts()).not.toContain('Task done');
  act(() => show({ message: 'First' }));
  act(() => jest.advanceTimersByTime(3000));
  act(() => show({ message: 'Second' }));
  act(() => jest.advanceTimersByTime(3000));
  expect(texts()).toEqual(['Second']);
  act(() => jest.advanceTimersByTime(1500));
  expect(texts()).toEqual([]);
  jest.useRealTimers();
});
