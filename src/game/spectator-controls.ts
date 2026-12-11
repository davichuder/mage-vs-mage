export function updateSpectatorView(current: ParentNode, next: ParentNode): boolean {
  const regions = ['.turn-panel', '.table-area', '.dice-panel', '.chronicle', '[data-spectator-notices]', '[data-spectator-effect]'];
  const text = ['[data-spectator-title]'];
  const buttons = ['[data-spectator-previous]', '[data-spectator-pause]', '[data-spectator-step]'];
  const oldNodes = [...regions, ...text, ...buttons].map(selector => current.querySelector<HTMLElement>(selector));
  const newNodes = [...regions, ...text, ...buttons].map(selector => next.querySelector<HTMLElement>(selector));
  if (oldNodes.some(node => !node) || newNodes.some(node => !node)) return false;
  const sidebar = current.querySelector<HTMLElement>('.sidebar');
  const nextSidebar = next.querySelector<HTMLElement>('.sidebar');
  if (sidebar && nextSidebar) sidebar.className = nextSidebar.className;
  const details = current.querySelector<HTMLDetailsElement>('.turn-details');
  const summaryFocused = !!details && document.activeElement === details.querySelector('summary');
  regions.forEach((_, index) => {
    oldNodes[index]!.innerHTML = newNodes[index]!.innerHTML;
    oldNodes[index]!.className = newNodes[index]!.className;
  });
  const nextDetails = current.querySelector<HTMLDetailsElement>('.turn-details');
  if (details && nextDetails) {
    nextDetails.open = details.open;
    if (summaryFocused) nextDetails.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
  }
  text.forEach((_, index) => {
    const i = regions.length + index;
    oldNodes[i]!.textContent = newNodes[i]!.textContent;
  });
  buttons.forEach((_, index) => {
    const i = regions.length + text.length + index;
    const oldButton = oldNodes[i] as HTMLButtonElement;
    const newButton = newNodes[i] as HTMLButtonElement;
    oldButton.innerHTML = newButton.innerHTML;
    oldButton.disabled = newButton.disabled;
    oldButton.setAttribute('aria-label', newButton.getAttribute('aria-label')!);
    oldButton.setAttribute('title', newButton.getAttribute('title')!);
    oldButton.parentElement!.setAttribute('title', newButton.parentElement!.getAttribute('title')!);
  });
  return true;
}
