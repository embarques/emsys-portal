type FixtureState = Window & {
  lifecycleCalls?: { url: string; body: unknown; method: string }[];
  failCancellation?: boolean;
};

export const apiClient = {
  post: async (url: string, body: unknown) => {
    const state = window as FixtureState;
    state.lifecycleCalls ??= [];
    state.lifecycleCalls.push({ method: "POST", url, body });
    if (state.failCancellation) {
      state.failCancellation = false;
      throw new Error("Temporary cancellation failure");
    }
    return { success: true, data: { id: "offset" } };
  },
};
