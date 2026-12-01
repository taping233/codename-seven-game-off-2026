/* Read-only compatibility boundary for the frozen card-writing tools.
 * Creation/import requests return to the library.
 * CARD_DESIGNER_WRITES_ENABLED remains false in the shared public facade. */
export function createCardDesigner(deps) {
  return {
    openCardDesigner: () => { deps.openCardLibrary(); },
    closeDesigner: () => { deps.closeLibPage(); },
    showCardsImportOverlay: () => { deps.openCardLibrary(); },
  };
}
