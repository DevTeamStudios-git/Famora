import { createContext, useContext } from 'react';
import type { PublicStatus, StatusChoice, StatusSnapshot } from './common/status';

export type StatusClient = {
  /** Null until the server answered, or when it is too old to know statuses. */
  statuses: StatusSnapshot | null;
  choose: (choice: StatusChoice) => Promise<void>;
};
export const StatusContext = createContext<StatusClient>({
  statuses: null,
  choose: async () => {},
});
export const useStatuses = () => useContext(StatusContext);

const OFFLINE = { state: 'OFFLINE', emoji: null, message: null } as const;
/** What others see of a member; null while nothing is known about anyone. */
export function useStatusOf() {
  const { statuses } = useStatuses();
  return (memberId?: string | null): PublicStatus | typeof OFFLINE | null =>
    statuses && memberId ? statuses.members[memberId] ?? OFFLINE : null;
}
