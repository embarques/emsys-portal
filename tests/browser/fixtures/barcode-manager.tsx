import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";

import { FeedbackProvider } from "@/components/app-shell/feedback-provider";
import { BarcodesWorkspace } from "@/components/barcodes/barcodes-workspace";
import { store } from "@/lib/store/store";

createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FeedbackProvider><BarcodesWorkspace /></FeedbackProvider>
    </QueryClientProvider>
  </Provider>,
);
