// What the browser tests share about a page that draws itself again whenever something changes.

/** Where an element is on the screen: { x, y, width, height }. A redraw may take it away between the wait and the measure; then it is looked for again. */
export async function boxOf(locator) {
  for (let i = 0; ; i++) {
    await locator.waitFor({ state: 'visible' });
    const box = await locator.boundingBox();
    if (box) return box;
    if (i === 50) throw new Error(`${locator} never stays still to be measured`);
  }
}
/** The middle of an element. */
export async function centreOf(locator) {
  const r = await boxOf(locator);
  return [r.x + r.width / 2, r.y + r.height / 2];
}
