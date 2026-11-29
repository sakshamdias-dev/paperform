import { useStore } from '../store';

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

/** Preload both the Editor chunk and a specific paper's questions (e.g. on hover/focus). */
export function prefetchPaper(paperId: string): void {
  void preloadEditorChunk();
  const state = useStore.getState();
  if (!state.paperQuestions.has(paperId)) {
    void state.fetchPaperQuestions(paperId);
  }
}
