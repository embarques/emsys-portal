type TypeStep = { onBack: () => void };

export function LoanEntryForm({ entry, typeStep }: { entry: { kind: string | null }; typeStep: TypeStep }) {
  return <>
    <button type="button" onClick={typeStep.onBack}>common.actions.previous</button>
    <output id="loan-entry">{entry.kind ?? ""}</output>
  </>;
}

export function PendingInventoryDispatchesPanel({ presentation, onBusyChange, typeStep }: { presentation?: string; onBusyChange?: (busy: boolean) => void; typeStep: TypeStep }) {
  return <div>
    <button type="button" onClick={typeStep.onBack}>Back from inventory payment</button>
    <output id="inventory-panel">{presentation ?? "page"}</output>
    <button type="button" onClick={() => onBusyChange?.(true)}>Start inventory save</button>
  </div>;
}
