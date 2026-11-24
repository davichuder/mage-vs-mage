// Run with a Playwright page that already displays a match.
async (page) => {
  const results = [];
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const result = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.board-cell')].slice(0, 6);
      if (cells.length !== 6) throw Error('Open a match before running this probe');
      cells[0].scrollIntoView({ block: 'center' });
      const overlaps = cells.slice(0, -1).map((cell, i) => Math.max(0,
        cell.getBoundingClientRect().right - cells[i + 1].getBoundingClientRect().left));
      const wrongHits = cells.filter(cell => {
        const box = cell.getBoundingClientRect();
        const hit = document.elementFromPoint(box.right - 5, box.y + box.height / 2);
        return hit?.closest('[data-cell]') !== cell;
      }).map(cell => cell.dataset.cell);
      return { overlaps, wrongHits };
    });
    results.push({ width, ...result });
  }
  if (results.some(r => r.overlaps.some(n => n > 0.5) || r.wrongHits.length)) {
    throw Error('S16 board overlap or incorrect hit target: ' + JSON.stringify(results));
  }
  return results;
}
