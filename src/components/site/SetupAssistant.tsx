"use client";

import { useEffect, useRef } from "react";
import { dockAssistant } from "@/components/chat/askAssistant";

/**
 * The website review's right-hand column: the assistant, docked beside the website (never over
 * it), with a first message about what was made, and the comments the owner pinned on the page.
 */
export function SetupAssistant({ intro, suggestions, commentsId }: { intro: string; suggestions: string[]; commentsId: string }) {
  const chat = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = chat.current;
    if (!el) return;
    // The chat panel may start listening just after this screen: ask again for a moment.
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      if (dockAssistant({ el, title: "Change it by asking", subtitle: "Sees every page of your website", intro, suggestions }) || ++tries > 40) return;
      timer = setTimeout(ask, 50);
    };
    ask();
    return () => {
      clearTimeout(timer);
      dockAssistant(null);
    };
  }, [intro, suggestions]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div id={commentsId} className="shrink-0 empty:hidden" />
      <div ref={chat} className="min-h-0 flex-1" />
    </div>
  );
}
