import type { SHARED_CATEGORIES, SharedPreview } from './common/config';

// What the server sends for the Shared section (src/server/queries/shared.ts).

export type SharedType = 'DOCUMENT' | 'CODE' | 'LINK';
export type SharedCategory = (typeof SHARED_CATEGORIES)[number];
export type SharedPost = {
  id: string;
  type: SharedType;
  title: string;
  description: string | null;
  category: SharedCategory;
  tags: string[];
  /** Null once the author has left the family. */
  author: { name: string; avatarUrl: string | null } | null;
  mine: boolean;
  createdAt: string;
  restricted: boolean;
  pinned: boolean;
  link: { url: string; domain: string; secure: boolean } | null;
  file: { name: string; ext: string; size: number } | null;
  preview: SharedPreview;
  imageUrl: string | null;
  can: { edit: boolean; delete: boolean; pin: boolean; download: boolean };
};
export type SharedVersion = {
  id: string;
  uploadedAt: string;
  replacedAt: string;
  name: string;
  size: number;
  canOpen: boolean;
};
export type SharedDetail = SharedPost & {
  allowDownload: boolean;
  /** Who can see it: only the author is told. */
  audience: { id: string; name: string }[] | null;
  versions: SharedVersion[];
};
export type SharedPage = { items: SharedPost[]; page: number; hasMore: boolean };
export type DeletedPost = {
  id: string;
  type: SharedType;
  title: string;
  deletedAt: string;
  byAdministrator: boolean;
  canRestore: boolean;
};
export type SharedPerson = { id: string; name: string; avatarUrl: string | null };
export type SharedFile = { url: string; name: string; mime: string; size: number };
export type SharedDraft = {
  draftId: string;
  type: SharedType;
  title: string;
  /** Set when the same file or link was already shared. Posting is allowed. */
  duplicate: { id: string; title: string } | null;
};
