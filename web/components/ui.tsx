"use client";
import { X } from "lucide-react";
import { Dialog, Tooltip } from "radix-ui";
import type { ReactNode } from "react";

export function Tip({ text, children, side = "top" }: { text: ReactNode; children: ReactNode; side?: "top" | "bottom" }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="tip" side={side} sideOffset={6} collisionPadding={8}>{text}</Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

type Sheet = { kind: "modal" | "drawer"; title: ReactNode; about?: ReactNode; tools?: ReactNode; wide?: boolean; open: boolean; onClose: () => void; children: ReactNode; foot?: ReactNode };
/** A dialog in the middle, or a drawer on the right. Both fill the screen on a phone. */
export function Sheet({ kind, title, about, tools, wide, open, onClose, children, foot }: Sheet) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className={`sheet ${kind}${wide ? " wide" : ""}`} {...(about ? {} : { "aria-describedby": undefined })}>
          <header>
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {about && <Dialog.Description asChild><div className="soft">{about}</div></Dialog.Description>}
            </div>
            {tools}
            <Dialog.Close className="icon-button" aria-label="Close"><X size={18} strokeWidth={1.75} /></Dialog.Close>
          </header>
          <div className="sheet-body" tabIndex={-1}>{children}</div>
          {foot && <footer>{foot}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
