"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/** A phone workspace page, sized to the visible area above the software keyboard. */
export function MobileInvoiceFormPage({ title, children }: { title: string; children: ReactNode }) {
  const pageRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const page = pageRef.current;
    const viewport = window.visualViewport;
    if (!page || !viewport) return;
    const resize = () => {
      page.style.height = `${viewport.height}px`;
      page.style.top = `${viewport.offsetTop}px`;
    };
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    window.addEventListener("resize", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <section
      ref={pageRef}
      aria-label={title}
      data-testid="mobile-invoice-page"
      className="fixed inset-x-0 top-0 z-50 flex h-dvh min-h-0 flex-col overflow-hidden bg-background pt-[env(safe-area-inset-top)]"
    >
      {children}
    </section>
  );
}
