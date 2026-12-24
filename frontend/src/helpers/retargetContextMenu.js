/**
 * Prevents the browser's native context menu when right-clicking over an open MUI Menu backdrop,
 * closes the current menu, and re-dispatches the contextmenu event to the element underneath.
 */
export const handleBackdropContextMenu = (e, closeMenu) => {
  e.preventDefault();
  e.stopPropagation();
  const { clientX, clientY } = e;
  if (typeof closeMenu === "function") {
    closeMenu();
  }
  requestAnimationFrame(() => {
    const target = document.elementFromPoint(clientX, clientY);
    if (target) {
      target.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX,
          clientY,
        })
      );
    }
  });
};
