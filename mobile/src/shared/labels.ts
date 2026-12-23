import { tKey } from '../avatar';
import type { IconName } from '../icons';
import { t } from '../i18n';
import { SHARED_CATEGORIES, sharedFileType, type SharedSort } from './common/config';
import type { SharedCategory, SharedPost } from './types';

const CATEGORIES: Record<SharedCategory, string> = {
  DOCUMENTS: tKey('Documents'),
  SCHOOL: tKey('School'),
  // "Home" alone already means the app's home page.
  HOME: tKey('Home (category)'),
  PROJECTS: tKey('Projects'),
  FUN: tKey('Fun'),
  OTHER: tKey('Other'),
};
export const categoryLabel = (category: SharedCategory) => t(CATEGORIES[category]);
export const categoryChoices = () =>
  SHARED_CATEGORIES.map(value => ({ value, label: categoryLabel(value) }));

export const sortChoices = (): { value: SharedSort; label: string }[] => [
  { value: 'newest', label: t('Newest first') },
  { value: 'oldest', label: t('Oldest first') },
  { value: 'title', label: t('Title (A to Z)') },
];

/** "PDF", "HTML", or the site a link goes to. */
export const kindLabel = (post: Pick<SharedPost, 'link' | 'file'>): string =>
  post.link?.domain ?? sharedFileType(post.file?.name ?? '')?.label ?? t('File');

export const kindIcon = (post: Pick<SharedPost, 'type' | 'preview'>): IconName =>
  post.type === 'LINK' ? (post.preview.youtubeId ? 'play' : 'link') : post.type === 'CODE' ? 'code' : 'file';
