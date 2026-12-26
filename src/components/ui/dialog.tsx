"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { useWorkspaceTabPortalContainer, useWorkspaceTabScope } from "@/lib/layout/workspace-tab-scope";

function Dialog({
  modal = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return (
    <DialogPrimitive.Root
      // Always modal by default so directory rows under a tab-scoped portal cannot
      // receive clicks/keys while a dialog is open (React portals still bubble to
      // the row's React parents). Pass modal={false} only for rare non-blocking overlays.
      modal={modal}
      {...props}
    />
  );
}

const DialogTrigger = DialogPrimitive.Trigger;
const DialogPortal = DialogPrimitive.Portal;
const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay> & {
    tabScoped?: boolean;
  }
>(({ className, tabScoped = false, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      // Dark pages need a stronger scrim; light pages stay moderate so content isn't crushed.
      "z-50 bg-black/55 backdrop-blur-[2px] dark:bg-black/75 dark:backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out",
      tabScoped ? "absolute inset-0" : "fixed inset-0",
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

/**
 * Publish the on-screen part of a tab's portal host as CSS variables so a dialog
 * can center on the workspace body instead of the whole window.
 */
function useWorkspaceBodyViewport(container: HTMLElement | null, enabled: boolean) {
  React.useLayoutEffect(() => {
    if (!enabled || !container) return;

    const update = () => {
      const rect = container.getBoundingClientRect();
      const left = Math.max(rect.left, 0);
      const right = Math.min(rect.right, window.innerWidth);
      const top = Math.max(rect.top, 0);
      const bottom = Math.min(rect.bottom, window.innerHeight);
      container.style.setProperty("--workspace-body-center-x", `${(left + right) / 2}px`);
      container.style.setProperty("--workspace-body-center-y", `${(top + bottom) / 2}px`);
      container.style.setProperty("--workspace-body-width", `${Math.max(right - left, 0)}px`);
      container.style.setProperty("--workspace-body-height", `${Math.max(bottom - top, 0)}px`);
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [container, enabled]);
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    /** Center within the visible workspace tab body and size to content within it. */
    centerInWorkspace?: boolean;
    /** Match the backdrop to dialogs displayed above shell overlays. */
    overlayClassName?: string;
  }
>(({
  className,
  children,
  onPointerDownOutside,
  onInteractOutside,
  onPointerDown,
  onMouseDown,
  onClick,
  onFocusOutside,
  onCloseAutoFocus,
  centerInWorkspace = false,
  overlayClassName,
  ...props
}, ref) => {
  const { t } = useTranslation();
  const scope = useWorkspaceTabScope();
  const portalContainer = useWorkspaceTabPortalContainer();
  const tabScoped = portalContainer != null;
  const centeredInBody = centerInWorkspace && tabScoped;
  useWorkspaceBodyViewport(portalContainer, centeredInBody);

  // Tabs keep their React state while hidden. Unmount the physical modal so
  // its focus, pointer and scroll locks cannot block the active workspace.
  // The Root keeps its open state, so returning to this tab restores the dialog.
  if (scope && !scope.isActive) return null;

  function isShellChromeInteraction(target: EventTarget | null) {
    if (!(target instanceof Element) || !portalContainer) return false;
    // Clicks on toast feedback or outside this tab's portal host (tab bar,
    // sidebar, other chrome) should not dismiss the dialog.
    if (target.closest("[data-feedback-toast]")) return true;
    return !portalContainer.contains(target);
  }

  function handlePointerDownOutside(
    event: Parameters<NonNullable<typeof onPointerDownOutside>>[0],
  ) {
    if (isShellChromeInteraction(event.detail.originalEvent.target)) {
      event.preventDefault();
      return;
    }

    onPointerDownOutside?.(event);
  }

  function handleInteractOutside(
    event: Parameters<NonNullable<typeof onInteractOutside>>[0],
  ) {
    if (isShellChromeInteraction(event.target)) {
      event.preventDefault();
      return;
    }

    onInteractOutside?.(event);
  }

  function stopPortalBubble<E extends React.SyntheticEvent>(
    event: E,
    next?: (event: E) => void,
  ) {
    // Dialog content is often rendered under a table row in React even though the
    // DOM node is portaled. Stop bubbling so row onClick does not open the record.
    event.stopPropagation();
    next?.(event);
  }

  return (
    <DialogPortal container={portalContainer ?? undefined}>
      <DialogOverlay tabScoped={tabScoped} className={overlayClassName} />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          // Always viewport-fixed so confirm/action dialogs stay on screen even
          // when the tab content is taller than the viewport. Overlay stays
          // absolute when tab-scoped so dimming remains inside the workspace tab.
          // popover/card surface + ring lifts the panel off page background in dark mode.
          "fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-y-auto -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl border border-border bg-popover p-6 text-popover-foreground shadow-2xl outline-none ring-1 ring-black/5 dark:ring-white/10",
          className,
          centeredInBody &&
            "left-[var(--workspace-body-center-x,50%)] top-[var(--workspace-body-center-y,50%)] max-h-[calc(var(--workspace-body-height,100dvh)-2rem)] max-w-[calc(var(--workspace-body-width,100vw)-2rem)]",
        )}
        onPointerDownOutside={handlePointerDownOutside}
        onInteractOutside={handleInteractOutside}
        onFocusOutside={(event) => {
          // Keep focus inside while nested portaled lists open; callers may still run.
          event.preventDefault();
          onFocusOutside?.(event);
        }}
        onCloseAutoFocus={(event) => {
          // Avoid returning focus to a table-row trigger that would then activate.
          event.preventDefault();
          onCloseAutoFocus?.(event);
        }}
        onPointerDown={(event) => stopPortalBubble(event, onPointerDown)}
        onMouseDown={(event) => stopPortalBubble(event, onMouseDown)}
        onClick={(event) => stopPortalBubble(event, onClick)}
        {...props}
      >
        {children}
        <DialogPrimitive.Close asChild>
          <Button type="button" variant="ghost" size="icon" className="absolute right-4 top-4" aria-label={t("common.actions.close")}>
            <X className="h-4 w-4" />
          </Button>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPortal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex shrink-0 flex-col space-y-2 text-left", className)} {...props} />
);

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn("text-lg font-semibold", className)} {...props} />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      // flex-wrap + min-w-0 keep long action labels from clipping sibling buttons.
      "sticky bottom-0 z-10 flex shrink-0 flex-col-reverse gap-2 bg-popover py-2 sm:flex-row sm:flex-wrap sm:justify-end [&>*]:min-w-0",
      className,
    )}
    {...props}
  />
);

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
};
