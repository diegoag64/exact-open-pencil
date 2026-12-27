import { join } from 'node:path'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { boardDriver } from '#tests/helpers/canvas/board-driver'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetup()
const board = boardDriver(() => editor.page)

test.use({ colorScheme: 'light' })

test('R draws the mode-specific node from a host drag', async () => {
  const { page, canvas } = editor
  const origin = 100
  for (const fixture of [
    { mode: 'design', tool: 'RECTANGLE', drag: [80, 70, 210, 145], box: [80, 70, 130, 75], thin: false },
    { mode: 'board', tool: 'SHAPE_WITH_TEXT', drag: [90, 75, 230, 150], box: [96, 80, 128, 64], thin: false },
    { mode: 'board', tool: 'SHAPE_WITH_TEXT', drag: [250, 420, 365, 422], box: [256, 416, 112, 0], thin: true }
  ]) {
    if (fixture.mode === 'board' && !fixture.thin) {
      await canvas.clearCanvas()
      await board.open()
    }
    await canvas.setView({ zoom: 1, panX: origin, panY: origin })
    await canvas.click(20, 20)
    await page.keyboard.press('r')
    const tool = await page.evaluate(() => window.openPencil?.getStore?.().state.activeTool)
    expect(tool).toBe(fixture.tool)
    const [x1, y1, x2, y2] = fixture.drag
    await canvas.drag(origin + x1, origin + y1, origin + x2, origin + y2)
    const entry = await page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Missing reference editor')
      const [id] = store.state.selectedIds
      const node = store.graph.getNode(id)
      if (store.state.selectedIds.size !== 1 || !node || node.parentId !== store.state.currentPageId) {
        throw new Error('Expected the drawn node selected on the current page')
      }
      const { type, x, y, width, height, shapeWithTextType } = node
      const mode = store.state.documentKind
      return { mode, type, box: [x, y, width, height], shapeKind: mode === 'board' ? shapeWithTextType : '' }
    })
    expect(entry.mode).toBe(fixture.mode)
    expect(entry.type).toBe(fixture.tool)
    expect(entry.box).toEqual(fixture.box)
    expect(entry.shapeKind).toBe(fixture.mode === 'board' ? 'SQUARE' : '')
    await waitForSettledScene(page)
    const output = process.env.BOARD_MODE_VISUAL_OUT
    if (output && !fixture.thin) {
      await page.screenshot({ path: join(output, `0302-openpencil-${fixture.mode}-r.png`) })
    }
    console.log('0302 R ' + JSON.stringify({ ...entry, tool, thin: fixture.thin }))
    await page.keyboard.press('Escape')
  }
})
