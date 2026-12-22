const { test, expect } = require('./fixtures');
const { gotoStudio, clearGrid, closeMobileControlsIfNeeded } = require('./helpers');

// Copy and paste carry each cell's hand and flam, whatever the natural alternation is
// where the paste lands.
test('Copy and paste keep the sticking and flams', async ({ page }) => {
  await gotoStudio(page);
  await page.waitForSelector('.measure-row');
  await clearGrid(page, 'A');
  await closeMobileControlsIfNeeded(page);

  const hands = await page.evaluate(async () => {
    const entryUrl = document.querySelector('script[type="module"][src*="main"]').src;
    const { gridA, renderAllMeasures, copySelection, pasteSelection, setRange } = await import(entryUrl);
    const stride = gridA.subdivision >= 4 ? 2 : 1;
    // Cell 0 is naturally R: make it L. The next hand group is naturally L.
    gridA.innerLabels[0] = '4';
    gridA.innerHands[0] = 'L';
    gridA.innerFlams[0] = '6';
    gridA.innerLabels[stride] = '5';
    renderAllMeasures(gridA);

    setRange(0, stride, gridA);
    copySelection(gridA);
    const dest = stride * 2; // naturally R, then L: the opposite of the copy
    gridA.caretIndex = dest;
    pasteSelection(gridA);
    return [gridA.innerHands[dest], gridA.innerHands[dest + stride], gridA.innerLabels[dest], gridA.innerFlams[dest], gridA.innerFlams[dest + stride]];
  });
  // The pasted L is kept (manual, since R is natural there); the pasted L in
  // the next group is natural, so it needs no override.
  expect(hands).toEqual(['L', null, '4', '6', '']);
});
