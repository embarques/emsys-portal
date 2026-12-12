import type { ReactNode } from "react";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { TooltipProvider } from "@/components/ui/tooltip";
import { FeedbackProvider } from "@/components/app-shell/feedback-provider";
import { ReduxProvider } from "@/providers/redux-provider";

const noop = () => {};
const fixtureRouter: AppRouterInstance = {
  back: noop,
  forward: noop,
  refresh: noop,
  push: noop,
  replace: noop,
  prefetch: noop,
};

export function BrowserFixtureRouter({ children }: { children: ReactNode }) {
  return <AppRouterContext.Provider value={fixtureRouter}>{children}</AppRouterContext.Provider>;
}

export function BrowserFixtureProviders({ children }: { children: ReactNode }) {
  return (
    <ReduxProvider>
      <BrowserFixtureRouter>
        <TooltipProvider><FeedbackProvider>{children}</FeedbackProvider></TooltipProvider>
      </BrowserFixtureRouter>
    </ReduxProvider>
  );
}
