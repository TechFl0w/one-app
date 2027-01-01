import type { Blueprint } from "@/schema/blueprint";
import { EditProvider, type EditMode } from "@/components/edit/EditProvider";
import { Sidebar } from "./Sidebar";
import { ChatPanel } from "@/components/chat/ChatPanel";
import type { ChatItem } from "@/agent/transcript";
import { GlobalSearch } from "./GlobalSearch";
import { SandboxProvider } from "@/components/sandbox/SandboxProvider";
import { RecordOpenerProvider } from "@/components/blocks/RecordOpener";
import { ThemeStyle } from "@/theme/ThemeStyle";
import { ShellFrame } from "./ShellFrame";
import type { SandboxBridge } from "@/sandbox/protocol";
import type { MenuCount } from "@/engine/menuCounts";

export function AppShell({
  blueprint,
  mode,
  basePath,
  businesses,
  sideSetup,
  sideBottom,
  footer,
  banner,
  transcript,
  chatId,
  chatTitle,
  sandbox,
  counts,
  chat = true,
  children,
}: {
  /** The assistant panel (off for control-center previews). */
  chat?: boolean;
  /** Live numbers next to pages in the menu. */
  counts?: Record<string, MenuCount>;
  /** Data access for generated components rendered in the browser. */
  sandbox: SandboxBridge;
  /** Owner chat so far (server mode). */
  transcript?: ChatItem[];
  /** The chat that transcript belongs to (the owner's most recent one). */
  chatId?: string | null;
  /** That chat's saved name. */
  chatTitle?: string | null;
  blueprint: Blueprint;
  mode: EditMode;
  basePath: string;
  businesses?: { id: string; name: string }[];
  /** Shown at the foot of the menu, above its last link (the "Finish setup" row). */
  sideSetup?: React.ReactNode;
  /** The menu's last link, beside the light/dark switch. */
  sideBottom?: React.ReactNode;
  footer?: React.ReactNode;
  banner?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <EditProvider blueprint={blueprint} mode={mode}>
    <SandboxProvider value={{ bridge: sandbox, basePath }}>
    <ThemeStyle />
    <RecordOpenerProvider>
    <ShellFrame>
      <GlobalSearch />
      <Sidebar basePath={basePath} businesses={businesses} setup={sideSetup} footer={footer} bottom={sideBottom} counts={counts} />
      <div className="flex min-w-0 flex-1 flex-col">
        {banner}
        {/* With the assistant's button floating at the bottom right, the page ends below it, so the last actions (Next, Save) are never under it. */}
        <main className={`flex-1 px-4 pt-6 md:px-8 md:pt-8 ${chat ? "pb-24" : "pb-6 md:pb-8"}`}>{children}</main>
      </div>
    </ShellFrame>
    </RecordOpenerProvider>
    {chat && <ChatPanel mode={mode} initialTranscript={transcript} initialChatId={chatId ?? null} initialTitle={chatTitle ?? null} />}
    </SandboxProvider>
    </EditProvider>
  );
}
