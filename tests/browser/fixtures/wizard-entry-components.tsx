export function LoanEntryForm({ entry }: { entry: { kind: string | null } }) {
  return <output id="loan-entry">{entry.kind ?? ""}</output>;
}

export function PendingInventoryDispatchesPanel({ presentation, onBusyChange, typeStep }: { presentation?: string; onBusyChange?: (busy: boolean) => void; typeStep?: { onBack?: () => void } }) {
  return <div>
    <output id="inventory-panel">{presentation ?? "page"}</output>
    <button type="button" onClick={() => onBusyChange?.(true)}>Start inventory save</button>
    <button type="button" onClick={typeStep?.onBack}>Back from inventory payment</button>
  </div>;
}
