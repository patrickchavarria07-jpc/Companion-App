import { useCallback, useRef, useState, type UIEvent } from 'react';

/**
 * Keeps the conversation pinned to the newest content only while the reader is already at the
 * bottom, so scrolling up to read during a streaming reply isn't interrupted. Call `stick()` after
 * content changes.
 */
export function useAutoScroll() {
  const [atBottom, setAtBottom] = useState(true);
  const follow = useRef(true);
  const bottom = useRef<HTMLDivElement>(null);

  /** Scrolls to the newest content if the reader is following it. */
  const stick = useCallback(() => {
    if (follow.current) bottom.current?.scrollIntoView({ block: 'end' });
  }, []);

  /** Re-attaches to the bottom without scrolling yet (the next content change scrolls). */
  const resume = useCallback(() => {
    follow.current = true;
    setAtBottom(true);
  }, []);

  const jumpToLatest = useCallback(() => {
    resume();
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [resume]);

  const onScroll = useCallback((event: UIEvent<HTMLElement>) => {
    const element = event.currentTarget;
    const near = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
    follow.current = near;
    setAtBottom(near);
  }, []);

  return { bottom, atBottom, stick, resume, jumpToLatest, onScroll };
}
