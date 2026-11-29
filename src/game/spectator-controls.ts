export function updateSpectatorView(current: ParentNode, next: ParentNode): boolean {
  const regions = ['.turn-panel', '.table-area', '.dice-panel', '.chronicle', '[data-spectator-notices]', '[data-spectator-effect]'];
  const text = ['.bot-status h2', '[data-spectator-pause]', '[data-spectator-step]'];
  const oldNodes = [...regions, ...text].map(selector => current.querySelector<HTMLElement>(selector));
  const newNodes = [...regions, ...text].map(selector => next.querySelector<HTMLElement>(selector));
  if (oldNodes.some(node => !node) || newNodes.some(node => !node)) return false;
  const sidebar = current.querySelector<HTMLElement>('.sidebar');
  const nextSidebar = next.querySelector<HTMLElement>('.sidebar');
  if (sidebar && nextSidebar) sidebar.className = nextSidebar.className;
  regions.forEach((_, index) => {
    oldNodes[index]!.innerHTML = newNodes[index]!.innerHTML;
    oldNodes[index]!.className = newNodes[index]!.className;
  });
  text.forEach((_, index) => {
    const i = regions.length + index;
    oldNodes[i]!.textContent = newNodes[i]!.textContent;
  });
  (oldNodes[oldNodes.length - 1] as HTMLButtonElement).disabled = (newNodes[newNodes.length - 1] as HTMLButtonElement).disabled;
  return true;
}
