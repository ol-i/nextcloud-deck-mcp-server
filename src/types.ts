/**
 * Type definitions for Nextcloud Deck API
 */

export interface Owner {
  primaryKey: string;
  uid: string;
  displayname?: string;
  type: number;
}

export interface Label {
  id: number | string;
  title: string;
  color: string;
  boardId?: number | string;
  cardId?: number | string;
  lastModified?: number;
  archived?: boolean;
  ETag?: string;
}

export interface Card {
  id: number | string;
  title: string;
  description?: string;
  stackId: number | string;
  type: string;
  lastModified?: number;
  lastEditor?: string | null;
  createdAt?: number;
  labels?: Label[];
  assignedUsers?: Owner[];
  attachmentCount?: number;
  commentsUnread?: number;
  commentsCount?: number;
  owner: Owner;
  order: number;
  archived?: boolean;
  duedate?: string | null;
  deletedAt?: number;
  ETag?: string;
  overdue?: number;
}

export interface Stack {
  id: number | string;
  title: string;
  boardId: number | string;
  deletedAt?: number;
  lastModified?: number;
  cards?: Card[];
  order: number;
  archived?: boolean;
  ETag?: string;
}

export interface Board {
  id: number | string;
  title: string;
  owner: Owner;
  color: string;
  archived?: boolean;
  labels?: Label[];
  acl?: unknown[];
  permissions?: {
    PERMISSION_READ?: boolean;
    PERMISSION_EDIT?: boolean;
    PERMISSION_MANAGE?: boolean;
    PERMISSION_SHARE?: boolean;
  };
  users?: unknown[];
  shared?: number;
  stacks?: Stack[];
  deletedAt?: number;
  lastModified?: number;
  settings?: unknown;
  ETag?: string;
}

export interface BoardBackup {
  board: Board | null;
  stacks: Array<{
    stack: Stack;
    cards: Card[];
  }>;
}

export interface ApiErrorResponse {
  error: string;
  code?: number;
  status?: number;
  message?: string;
}

export interface CreateBoardRequest {
  title: string;
  color?: string;
}

export interface UpdateBoardRequest extends Partial<Board> {
  title?: string;
  color?: string;
  archived?: boolean;
}

export interface CreateStackRequest {
  title: string;
  order?: number;
}

export interface UpdateStackRequest extends Partial<Stack> {
  title?: string;
  order?: number;
  archived?: boolean;
}

export interface CreateCardRequest {
  title: string;
  description?: string;
  type?: string;
  order?: number;
}

export interface UpdateCardRequest extends Partial<Card> {
  title?: string;
  description?: string;
  archived?: boolean;
  order?: number;
  duedate?: string | null;
}

export interface MoveCardRequest {
  stackId: number;
  order?: number;
}

export interface CreateLabelRequest {
  title: string;
  color?: string;
}

export interface UpdateLabelRequest extends Partial<Label> {
  title?: string;
  color?: string;
  archived?: boolean;
}

export interface ReorderStacksRequest {
  stackId: string;
  order: number;
}
