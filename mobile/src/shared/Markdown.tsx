import React, { useMemo } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { AppText } from '../components';
import { t } from '../i18n';
import { radius, space, usePalette, type TypeRole } from '../theme';
import { notifyError } from '../ui';
import { parseMarkdown, type Block, type Inline } from './common/markdown';

// Draws the parser's plain data with native elements. Nothing in the file can
// become HTML or load anything by itself.

function Inlines({ nodes }: { nodes: Inline[] }) {
  const c = usePalette();
  return nodes.map((node, index) => {
    switch (node.type) {
      case 'text':
        return node.text;
      case 'code':
        return (
          <Text key={index} style={{ fontFamily: 'monospace', backgroundColor: c.subtle }}>
            {node.text}
          </Text>
        );
      case 'link':
        return (
          <Text
            key={index}
            accessibilityRole="link"
            onPress={() => void Linking.openURL(node.url).catch(notifyError)}
            style={{ color: c.primary, textDecorationLine: 'underline' }}
          >
            <Inlines nodes={node.children} />
          </Text>
        );
      default:
        return (
          <Text
            key={index}
            style={
              node.type === 'strong'
                ? { fontWeight: '700' }
                : node.type === 'em'
                ? { fontStyle: 'italic' }
                : { textDecorationLine: 'line-through' }
            }
          >
            <Inlines nodes={node.children} />
          </Text>
        );
    }
  });
}

const headingRole = (level: number): TypeRole => (level === 1 ? 'title' : level < 4 ? 'heading' : 'body');

function BlockView({ block }: { block: Block }) {
  const c = usePalette();
  switch (block.type) {
    case 'heading':
      return (
        <AppText
          selectable
          accessibilityRole="header"
          role={headingRole(block.level)}
          style={{ fontWeight: '600' }}
        >
          <Inlines nodes={block.children} />
        </AppText>
      );
    case 'paragraph':
      return (
        <AppText selectable>
          <Inlines nodes={block.children} />
        </AppText>
      );
    case 'code':
      return (
        <ScrollView
          horizontal
          style={{ borderRadius: radius.control, backgroundColor: c.subtle }}
          contentContainerStyle={{ padding: space.md }}
        >
          <AppText selectable role="secondary" style={{ fontFamily: 'monospace' }}>
            {block.text}
          </AppText>
        </ScrollView>
      );
    case 'quote':
      return (
        <View
          style={{ borderLeftWidth: 3, borderLeftColor: c.line, paddingLeft: space.md, gap: space.sm }}
        >
          <Blocks blocks={block.blocks} />
        </View>
      );
    case 'list':
      return (
        <View style={{ gap: space.xs }}>
          {block.items.map((item, index) => (
            <View key={index} style={{ flexDirection: 'row', gap: space.sm }}>
              <AppText
                tone="muted"
                accessibilityLabel={
                  item.checked === null ? undefined : item.checked ? t('Done') : t('To do')
                }
              >
                {item.checked !== null
                  ? item.checked
                    ? '☑'
                    : '☐'
                  : block.ordered
                  ? `${block.start + index}.`
                  : '•'}
              </AppText>
              <View style={{ flex: 1, gap: space.xs }}>
                <Blocks blocks={item.blocks} />
              </View>
            </View>
          ))}
        </View>
      );
    case 'table':
      return (
        <ScrollView horizontal>
          <View style={{ borderWidth: 1, borderColor: c.line, borderRadius: radius.chip }}>
            {[block.head, ...block.rows].map((row, line) => (
              <View
                key={line}
                style={{
                  flexDirection: 'row',
                  borderTopWidth: line ? 1 : 0,
                  borderTopColor: c.line,
                  backgroundColor: line ? undefined : c.subtle,
                }}
              >
                {row.map((cell, column) => (
                  <View key={column} style={{ width: 140, padding: space.sm }}>
                    <AppText selectable role="secondary" style={line ? undefined : { fontWeight: '600' }}>
                      <Inlines nodes={cell} />
                    </AppText>
                  </View>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      );
    case 'rule':
      return <View style={{ height: 1, backgroundColor: c.line }} />;
  }
}
const Blocks = ({ blocks }: { blocks: Block[] }) =>
  blocks.map((block, index) => <BlockView key={index} block={block} />);

export function Markdown({ source }: { source: string }) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  return (
    <View style={{ gap: space.md }}>
      <Blocks blocks={blocks} />
    </View>
  );
}
