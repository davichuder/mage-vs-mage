// Run against local Vite in an isolated Playwright context.
async (page, base = 'http://127.0.0.1:5175') => {
  const context = await page.context().browser().newContext({ reducedMotion: 'reduce' });
  const p = await context.newPage();
  try {
    await p.goto(`${base}/lab.html`);
    const back = p.getByRole('link', { name: 'Volver al juego' });
    await p.keyboard.press('Tab');
    await p.keyboard.press('Tab');
    const style = () => back.evaluate(el => getComputedStyle(el).backgroundColor);
    const idle = await style();
    if (!await back.evaluate(el => el.matches(':focus-visible'))) throw Error('Return link is not keyboard focusable');
    await back.hover();
    await p.waitForTimeout(250);
    const hoverChanged = idle !== await style();
    await p.keyboard.press('Enter');
    await p.getByRole('button', { name: 'Dos jugadores · misma pantalla' }).click();
    await p.locator('#south-name').fill('Sur');
    await p.locator('#north-name').fill('Norte');
    await p.getByRole('button', { name: 'Comenzar duelo' }).click();
    for (let i = 0; i < 30; i++) {
      const next = p.locator('[data-roll-next]');
      await next.waitFor();
      const last = await next.textContent() === 'Comenzar turno';
      await next.click();
      if (last) break;
    }
    const exit = p.getByRole('button', { name: 'Salir', exact: true });
    const modal = p.getByRole('dialog', { name: '¿Abandonar la partida?' });
    let nativePrompts = 0;
    p.on('dialog', prompt => { nativePrompts++; void prompt.dismiss(); });
    await exit.click();
    if (!await modal.isVisible() || !hoverChanged || nativePrompts) throw Error(`Expected hover and in-page exit confirmation: hover=${hoverChanged}, native=${nativePrompts}`);
    const stay = modal.getByRole('button', { name: 'Seguir jugando' });
    if (!await stay.evaluate(el => el === document.activeElement)) throw Error('The safe action must receive focus first');
    await p.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    if (!await exit.evaluate(el => el === document.activeElement)) throw Error('Closing confirmation must restore focus');
    await p.locator('[data-home]').click();
    await stay.click();
    await modal.waitFor({ state: 'hidden' });
    await exit.click();
    await modal.getByRole('button', { name: 'Abandonar partida' }).click();
    await p.getByRole('button', { name: 'Dos jugadores · misma pantalla' }).waitFor();
    return { hoverChanged, nativePrompts, homeAfterConfirm: true };
  } finally { await context.close(); }
}
