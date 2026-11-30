/**
 * Nextcloud Deck API Client
 * Handles all HTTP communication with the Nextcloud Deck API
 */

import type {
  Board,
  Stack,
  Card,
  Label,
  CreateBoardRequest,
  UpdateBoardRequest,
  CreateStackRequest,
  UpdateStackRequest,
  CreateCardRequest,
  UpdateCardRequest,
  MoveCardRequest,
  CreateLabelRequest,
  UpdateLabelRequest,
  BoardBackup
} from './types.js';

export interface AuthConfig {
  token?: string;
  username?: string;
  password?: string;
}

export class DeckApiClient {
  private baseUrl: string;
  private apiBase: string;
  private authHeaders: Record<string, string>;

  constructor(baseUrl: string, auth: AuthConfig) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.apiBase = `${this.baseUrl}/index.php/apps/deck/api/v1.0`;

    if (auth.token) {
      this.authHeaders = { Authorization: `Bearer ${auth.token}` };
    } else if (auth.username && auth.password) {
      const credentials = Buffer.from(`${auth.username}:${auth.password}`).toString('base64');
      this.authHeaders = { Authorization: `Basic ${credentials}` };
    } else {
      throw new Error('Either token or username+password must be provided for authentication');
    }
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.apiBase}${path}`, {
      method,
      headers: {
        ...this.authHeaders,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'OCS-APIREQUEST': 'true'
      },
      body: body ? JSON.stringify(body) : undefined
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`${method} ${path} -> ${res.status}: ${text}`);
    }

    return res.json();
  }

  // Board operations
  async getBoards(): Promise<Board[]> {
    return this.request<Board[]>('GET', '/boards');
  }

  async getBoard(boardId: string): Promise<Board> {
    return this.request<Board>('GET', `/boards/${boardId}`);
  }

  async createBoard(data: CreateBoardRequest): Promise<Board> {
    return this.request<Board>('POST', '/boards', data);
  }

  async updateBoard(boardId: string, data: UpdateBoardRequest): Promise<Board> {
    return this.request<Board>('PUT', `/boards/${boardId}`, data);
  }

  async archiveBoard(boardId: string, existing?: Board): Promise<Board> {
    const merged = existing ? { ...existing, archived: true } : { archived: true };
    return this.request<Board>('PUT', `/boards/${boardId}`, merged);
  }

  async restoreBoard(boardId: string, existing?: Board): Promise<Board> {
    const merged = existing ? { ...existing, archived: false } : { archived: false };
    return this.request<Board>('PUT', `/boards/${boardId}`, merged);
  }

  // Stack operations
  async getStacks(boardId: string): Promise<Stack[]> {
    return this.request<Stack[]>('GET', `/boards/${boardId}/stacks`);
  }

  async getStack(boardId: string, stackId: string): Promise<Stack> {
    return this.request<Stack>('GET', `/boards/${boardId}/stacks/${stackId}`);
  }

  async createStack(boardId: string, data: CreateStackRequest): Promise<Stack> {
    return this.request<Stack>('POST', `/boards/${boardId}/stacks`, data);
  }

  async updateStack(boardId: string, stackId: string, data: UpdateStackRequest): Promise<Stack> {
    return this.request<Stack>('PUT', `/boards/${boardId}/stacks/${stackId}`, data);
  }

  async archiveStack(boardId: string, stackId: string, existing?: Stack): Promise<Stack> {
    const merged = existing ? { ...existing, archived: true } : { archived: true };
    return this.request<Stack>('PUT', `/boards/${boardId}/stacks/${stackId}`, merged);
  }

  async restoreStack(boardId: string, stackId: string, existing?: Stack): Promise<Stack> {
    const merged = existing ? { ...existing, archived: false } : { archived: false };
    return this.request<Stack>('PUT', `/boards/${boardId}/stacks/${stackId}`, merged);
  }

  // Card operations
  async getCard(cardId: string, boardId?: string, stackId?: string): Promise<Card | null> {
    try {
      if (boardId && stackId) {
        return await this.request<Card>('GET', `/boards/${boardId}/stacks/${stackId}/cards/${cardId}`);
      }
      return await this.request<Card>('GET', `/cards/${cardId}`);
    } catch {
      return null;
    }
  }

  /**
   * Find a card (including archived ones) by scanning all stacks of a board.
   * Archived cards are not returned by the regular stack listing, but the
   * stack-scoped card GET still resolves them.
   */
  async findCardAnywhere(boardId: string, cardId: string): Promise<Card | null> {
    const stacks = await this.getStacks(boardId);
    if (!Array.isArray(stacks)) return null;
    for (const s of stacks) {
      const found = await this.getCard(cardId, boardId, String(s.id));
      if (found?.id) return found;
    }
    return null;
  }

  /**
   * Restore a card using the dedicated unarchive endpoint
   * (PUT /boards/{boardId}/stacks/{stackId}/cards/{cardId}/unarchive).
   */
  async unarchiveCard(boardId: string, stackId: string, cardId: string): Promise<Card> {
    return this.request<Card>('PUT', `/boards/${boardId}/stacks/${stackId}/cards/${cardId}/unarchive`);
  }

  /**
   * Archive a card using the dedicated archive endpoint
   * (PUT /boards/{boardId}/stacks/{stackId}/cards/{cardId}/archive).
   */
  async archiveCardDirect(boardId: string, stackId: string, cardId: string): Promise<Card> {
    return this.request<Card>('PUT', `/boards/${boardId}/stacks/${stackId}/cards/${cardId}/archive`);
  }

  async getStackCards(boardId: string, stackId: string): Promise<Card[]> {
    const stack = await this.getStack(boardId, stackId);
    return Array.isArray(stack) ? stack as unknown as Card[] : (stack.cards || []);
  }

  async createCard(boardId: string, stackId: string, data: CreateCardRequest): Promise<Card> {
    return this.request<Card>('POST', `/boards/${boardId}/stacks/${stackId}/cards`, data);
  }

  async updateCard(boardId: string, stackId: string, cardId: string, data: UpdateCardRequest): Promise<Card> {
    return this.request<Card>('PUT', `/boards/${boardId}/stacks/${stackId}/cards/${cardId}`, data);
  }

  async moveCard(boardId: string, stackId: string, cardId: string, data: MoveCardRequest): Promise<Card> {
    return this.request<Card>('PUT', `/boards/${boardId}/stacks/${stackId}/cards/${cardId}/reorder`, data);
  }

  async archiveCard(boardId: string, stackId: string, cardId: string, existing?: Card): Promise<Card> {
    const merged = existing ? { ...existing, archived: true } : { archived: true } as UpdateCardRequest;
    // Ensure minimal required fields
    if (!merged.type) merged.type = 'plain';
    if (existing?.title && !merged.title) merged.title = existing.title;
    if (!('description' in merged)) merged.description = merged.description ?? null;
    if (!merged.owner && existing?.owner) merged.owner = existing.owner;
    if (typeof merged.order === 'undefined' && typeof existing?.order !== 'undefined') {
      merged.order = Number(existing.order);
    }
    return this.request<Card>('PUT', `/boards/${boardId}/stacks/${stackId}/cards/${cardId}`, merged);
  }

  async restoreCard(boardId: string, stackId: string, cardId: string, existing?: Card): Promise<Card> {
    if (!existing) {
      throw new Error(`Card ${cardId} not found - cannot restore without existing card data`);
    }
    const merged = { ...existing, archived: false };
    return this.request<Card>('PUT', `/boards/${boardId}/stacks/${stackId}/cards/${cardId}`, merged);
  }

  // Label operations
  async getLabel(boardId: string, labelId: string): Promise<Label> {
    return this.request<Label>('GET', `/boards/${boardId}/labels/${labelId}`);
  }

  async createLabel(boardId: string, data: CreateLabelRequest): Promise<Label> {
    return this.request<Label>('POST', `/boards/${boardId}/labels`, data);
  }

  async updateLabel(boardId: string, labelId: string, data: UpdateLabelRequest): Promise<Label> {
    return this.request<Label>('PUT', `/boards/${boardId}/labels/${labelId}`, data);
  }

  async archiveLabel(boardId: string, labelId: string, existing?: Label): Promise<Label> {
    const merged = existing ? { ...existing, archived: true } : { archived: true };
    return this.request<Label>('PUT', `/boards/${boardId}/labels/${labelId}`, merged);
  }

  async restoreLabel(boardId: string, labelId: string, existing?: Label): Promise<Label> {
    const merged = existing ? { ...existing, archived: false } : { archived: false };
    return this.request<Label>('PUT', `/boards/${boardId}/labels/${labelId}`, merged);
  }

  // Advanced operations
  async findCard(boardId: string, stackId: string, cardId: string): Promise<Card | null> {
    try {
      // Try direct card lookup first
      const direct = await this.getCard(cardId);
      if (direct?.id) {
        console.error(`findCard: direct GET /cards/${cardId} returned id=${direct.id}`);
        return direct;
      }
    } catch (e) {
      console.error(`findCard: direct GET /cards/${cardId} failed:`, e && ((e as Error).message || e));
    }

    // Try the provided stack
    try {
      const stack = await this.getStack(boardId, stackId);
      console.error(`findCard: fetched stack ${stackId} response type=${typeof stack}`);
      
      const candidates = Array.isArray(stack) ? stack as unknown as Card[] : (stack.cards || []);
      console.error(`findCard: candidates length=${candidates.length}`);
      
      const found = candidates.find(c => String(c.id) === String(cardId));
      if (found) return found;
    } catch (e) {
      console.error(`findCard: failed to search in stack ${stackId}`, e);
    }

    // Scan all stacks
    try {
      const stacks = await this.getStacks(boardId);
      if (Array.isArray(stacks)) {
        for (const s of stacks) {
          console.error(`findCard: scanning stack id=${s.id} title=${s.title}`);
          try {
            const sdetail = await this.getStack(boardId, String(s.id));
            const candidates = Array.isArray(sdetail) ? sdetail as unknown as Card[] : (sdetail.cards || []);
            console.error(`findCard: candidates length=${candidates.length}`);
            
            const found = candidates.find(c => String(c.id) === String(cardId));
            if (found) return found;
          } catch (err) {
            console.error(`findCard: failed to fetch stack ${s.id}`, err);
          }
        }
      }
    } catch (e) {
      console.error(`findCard: failed to list stacks`, e);
    }

    console.error(`findCard: finished scanning board ${boardId} and did not find card ${cardId}`);
    return null;
  }

  async getAllCards(boardId: string, includeArchived = false): Promise<Card[]> {
    const cards: Card[] = [];
    const stacks = await this.getStacks(boardId);
    
    if (Array.isArray(stacks)) {
      for (const s of stacks) {
        try {
          const sdetail = await this.getStack(boardId, String(s.id));
          const candidates = Array.isArray(sdetail) ? sdetail as unknown as Card[] : (sdetail.cards || []);
          
          for (const c of candidates) {
            if (includeArchived || !c.archived) {
              cards.push(c);
            }
          }
        } catch (e) {
          console.error(`getAllCards: failed to fetch stack ${s.id}`, e && ((e as Error).message || e));
        }
      }
    }
    
    return cards;
  }

  async searchCards(boardId: string, query: string): Promise<Card[]> {
    const stacks = await this.getStacks(boardId);
    const allCards: Card[] = [];
    
    if (Array.isArray(stacks)) {
      for (const s of stacks) {
        try {
          const sdetail = await this.getStack(boardId, String(s.id));
          const candidates = Array.isArray(sdetail) ? sdetail as unknown as Card[] : (sdetail.cards || []);
          allCards.push(...candidates);
        } catch (e) {
          console.error(`searchCards: failed to fetch stack ${s.id}`, e);
        }
      }
    }
    
    const q = String(query).toLowerCase();
    return allCards.filter(c => 
      (c.title && String(c.title).toLowerCase().includes(q)) ||
      (c.description && String(c.description).toLowerCase().includes(q))
    );
  }

  async backupBoard(boardId: string): Promise<BoardBackup> {
    const snapshot: BoardBackup = {
      board: null,
      stacks: []
    };

    try {
      snapshot.board = await this.getBoard(boardId);
    } catch (e) {
      console.error('backupBoard: failed to get board', e && ((e as Error).message || e));
    }

    try {
      const stacks = await this.getStacks(boardId);
      if (Array.isArray(stacks)) {
        for (const s of stacks) {
          try {
            const sdetail = await this.getStack(boardId, String(s.id));
            const cards = Array.isArray(sdetail) ? sdetail as unknown as Card[] : (sdetail.cards || []);
            snapshot.stacks.push({ stack: s, cards });
          } catch (e) {
            console.error(`backupBoard: failed stack detail ${s.id}`, e && ((e as Error).message || e));
            snapshot.stacks.push({ stack: s, cards: [] });
          }
        }
      }
    } catch (e) {
      console.error('backupBoard: failed to list stacks', e && ((e as Error).message || e));
    }

    return snapshot;
  }
}
