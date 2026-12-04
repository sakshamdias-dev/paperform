import { useStore } from '../store';
import { isGuestUser } from './guestWorkspace';

let editorPreloadPromise: Promise<unknown> | null = null;

/** Preload the Editor JS chunk once so opening any paper has zero route-bundle delay. */
export function preloadEditorChunk(): Promise<unknown> {
  if (!editorPreloadPromise) {
    editorPreloadPromise = import('../pages/Editor').catch(() => {
      editorPreloadPromise = null;
    });
  }
  return editorPreloadPromise;
}

/** Extract paperId when the current browser URL is `/editor/:id`. */
export function getActiveEditorPaperId(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/editor\/([^/?#]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

/**
 * Fire `paper_questions?select=*,questions(*)` FIRST (plus single-paper metadata if uncached)
 * and preload the Editor chunk in parallel. Deduplicated via store's 2s in-flight cache.
 */
export function prefetchPaper(paperId: string): Promise<void> {
  if (!paperId) return Promise.resolve();
  const state = useStore.getState();
  if (isGuestUser(state.user)) {
    void preloadEditorChunk();
    return Promise.resolve();
  }

  // Dispatch paper_questions network request FIRST before chunk imports or secondary queries
  const pqPromise = state.fetchPaperQuestions(paperId);
  if (!state.questionPapers.some((p) => p.id === paperId)) {
    void state.fetchQuestionPaperById(paperId);
  }
  void preloadEditorChunk();
  return pqPromise;
}

/**
 * If the app boots directly on `/editor/:id` (direct link or page refresh),
 * dispatch `paper_questions` immediately at module load (t = 0ms) before React mounts.
 */
export function primeInitialEditorRoute(): void {
  const editorPaperId = getActiveEditorPaperId();
  if (!editorPaperId) return;
  void prefetchPaper(editorPaperId);
}
