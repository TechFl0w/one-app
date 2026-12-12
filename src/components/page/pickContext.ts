"use client";

import { createContext } from "react";
import type { PickedElement } from "@/sandbox/protocol";

/**
 * A page's comment mode: while set, custom screens on the page report a click as the element under
 * it (instead of acting on it), with where it is on screen. Provided by EditablePage, read by SandboxFrame.
 */
export type PagePick = (picked: PickedElement & { clientX: number; clientY: number }, componentId?: string) => void;
export const PagePickContext = createContext<PagePick | null>(null);
