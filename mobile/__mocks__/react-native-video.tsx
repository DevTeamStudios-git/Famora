import React, { useImperativeHandle } from 'react';
import { View } from 'react-native';

export const seek = jest.fn();

/** Tests call the player's events (onLoad, onProgress, onError) themselves. */
export default function Video({ ref, ...props }: React.ComponentProps<typeof View> & { ref?: React.Ref<unknown> }) {
  useImperativeHandle(ref, () => ({ seek }));
  return <View {...props} />;
}
