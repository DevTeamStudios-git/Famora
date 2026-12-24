import { createContext, useContext } from 'react';
import type { NotificationItem } from './common/settings';

export type Read = { id: string } | { conversationId: string } | { all: true };
export type NotificationClient = {
  unread: number;
  /** Changes whenever the list did. */
  revision: number;
  /** What just happened, until it is dismissed or its time is up. */
  banner: NotificationItem | null;
  dismiss: () => void;
  read: (which: Read) => Promise<void>;
  /** Says that this conversation is open. Returns the function that ends it. */
  view: (conversationId: string) => () => void;
};
export const NotificationContext = createContext<NotificationClient>({
  unread: 0,
  revision: 0,
  banner: null,
  dismiss: () => {},
  read: async () => {},
  view: () => () => {},
});
export const useNotifications = () => useContext(NotificationContext);
