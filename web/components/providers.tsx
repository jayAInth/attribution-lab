"use client";
import { Tooltip } from "radix-ui";
import type { ReactNode } from "react";

export const Providers = ({ children }: { children: ReactNode }) => <Tooltip.Provider delayDuration={300}>{children}</Tooltip.Provider>;
