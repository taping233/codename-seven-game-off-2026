export function captureDevConsoleOrigin(UI, game, cardPageOpen) {
  const { overlay, ovBody: body, ovTitle } = UI.el;
  const visible = !overlay.hidden && !overlay.classList.contains('closing') && !overlay.dataset.uiClosing;
  return {
    visible,
    state: game.state,
    battleActive: game.battleActive,
    cardPageOpen,
    html: visible ? body.innerHTML : '',
    nodes: visible ? [...body.childNodes] : [],
    title: ovTitle?.innerHTML || '',
    mode: UI._lastMode,
    acts: { ...UI._acts },
    input: UI._inputHandler,
    hover: UI._hoverHandler,
    roomActive: UI._roomActive,
    bagClose: UI._bagCloseHook,
    returnFocus: UI._overlayReturnFocus,
    focus: body.ownerDocument.activeElement,
  };
}
