import { join } from 'node:path'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { boardDriver } from '#tests/helpers/canvas/board-driver'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import { specDriver } from '#tests/helpers/canvas/spec-driver'
import type { SceneNode } from '@open-pencil/scene-graph'

const editor = useEditorSetup()
const board = boardDriver(() => editor.page)

test.use({ colorScheme: 'light' })

test('edit a Markdown paragraph, undo, redo and reopen its FIG', async () => {
  const { page, canvas } = editor
  const spec = specDriver(() => page)
  const source = '# Release notes\n\nVerify the workspace.\n\n- [x] Native edit\n'
  const extra = ' Review the updated toolbar and confirm that saved designs reopen with their latest edits.'
  const edited = source.replace('workspace.', 'workspace.' + extra)
  await canvas.clearCanvas()
  await canvas.setView({ zoom: 1, panX: -200, panY: -80 })
  await page.getByTestId('properties-tab-design').click()
  const id = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Missing reference editor')
    return store.createSpec(store.state.currentPageId, { x: 250, y: 165 }).spec.id
  })
  await spec.setMarkdown(id, source)

  async function record(phase: string, markdown: string) {
    await expect.poll(async () => (await spec.specs()).map(s => s.markdown)).toEqual([markdown])
    await expect.poll(spec.fontsReady).toBe(true)
    await waitForSettledScene(page)
    const [current] = await spec.specs()
    expect(current.id).toBe(id)
    const snapshot = await page.evaluate(id => {
      const store = window.openPencil?.getStore?.()
      const root = store?.graph.getNode(id)
      if (!store || !root) throw new Error('Missing spec')
      const graph = store.graph
      function visit(node: SceneNode): object {
        const { type, text, x, y, width, height, textParagraphs } = node
        return {
          type, text, box: [x, y, width, height],
          lists: textParagraphs.map(p => p.listType + (p.checked ? '+' : '')),
          children: graph.getChildren(node.id).map(visit)
        }
      }
      return { tree: visit(root), undo: store.undo.undoLabel ?? '', redo: store.undo.redoLabel ?? '' }
    }, current.id)
    const kinds = current.blocks.map(block => block.kind)
    const blockIds = current.blocks.map(block => block.id)
    expect(kinds).toEqual(['heading', 'paragraph', 'list'])
    console.log('0302 M ' + JSON.stringify({
      phase, markdown: current.markdown, ...snapshot, tree: { ...snapshot.tree, kinds, blockIds }
    }))
    const output = process.env.BOARD_MODE_VISUAL_OUT
    if (output && phase === 'edited') {
      await page.screenshot({ path: join(output, '0302-openpencil-markdown.png') })
    }
  }

  await record('before', source)
  await page.getByTestId('spec-edit-markdown').click()
  await expect(page.getByTestId('code-panel-source')).toHaveText('Markdown')
  await page.locator('[data-slot="code-editor"] .cm-content').getByText('Verify the workspace.').click()
  await page.keyboard.press('End')
  await page.keyboard.insertText(extra)
  await record('edited', edited)
  await spec.undo()
  await record('undo', source)
  await page.evaluate(() => window.openPencil?.getStore?.().redoAction())
  await record('redo', edited)
  await page.evaluate(async () => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Missing reference editor')
    let saved: Uint8Array | undefined
    await store.saveFigFileCopy(async bytes => { saved = bytes })
    if (!saved) throw new Error('No FIG copy')
    await store.openFigFile(new File([new Uint8Array(saved)], 'Release.fig'))
  })
  await record('reopen', edited)
})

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

test('a connected shape moves, deletes and comes back with its connector', async () => {
  const { page, canvas } = editor
  const origin = 100
  await canvas.clearCanvas()
  await board.open()
  await canvas.setView({ zoom: 1, panX: origin, panY: origin })
  await canvas.click(20, 20)
  const drag = (x1: number, y1: number, x2: number, y2: number) =>
    canvas.drag(origin + x1, origin + y1, origin + x2, origin + y2)
  const drawn = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Missing reference editor')
      const [id] = store.state.selectedIds
      const node = store.graph.getNode(id)
      if (store.state.selectedIds.size !== 1 || !node) throw new Error('Expected one drawn node')
      return { id, type: node.type, center: [node.x + node.width / 2, node.y + node.height / 2] }
    })

  // A new shape or sticky opens its text for typing; Escape ends that and keeps it selected.
  await page.keyboard.press('r')
  await drag(90, 75, 230, 150)
  await page.keyboard.press('Escape')
  const a = await drawn()
  await page.keyboard.press('s')
  await canvas.click(origin + 370, origin + 210)
  await page.keyboard.press('Escape')
  const b = await drawn()
  await page.keyboard.press('x')
  await drag(a.center[0], a.center[1], b.center[0], b.center[1])
  // The connector tool stays armed with nothing selected; V goes back to moving.
  await page.keyboard.press('v')
  const connector = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Missing reference editor')
    const connectors = store.graph
      .getChildren(store.state.currentPageId)
      .filter((node) => node.type === 'CONNECTOR')
    if (connectors.length !== 1) throw new Error('Expected one connector')
    return { id: connectors[0].id }
  })

  const record = async (phase: string) => {
    await waitForSettledScene(page)
    const entry = await page.evaluate(
      ({ phase, a, b, connector }) => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('Missing reference editor')
        const box = (id: string) => {
          const node = store.graph.getNode(id)
          return node ? [node.x, node.y, node.width, node.height] : null
        }
        const route = () => {
          const node = store.graph.getNode(connector)
          if (!node) return null
          const line = store.graph.getChildren(node.id).find((child) => child.type === 'VECTOR')
          const network = line?.vectorNetwork
          if (!line || !network) throw new Error('Missing connector line')
          if (node.parentId !== store.state.currentPageId || line.rotation || line.flipX) {
            throw new Error('Expected an untransformed connector on the page')
          }
          const point = (x: number, y: number) => `${node.x + line.x + x} ${node.y + line.y + y}`
          const path = network.segments
            .map(({ start, end, tangentStart, tangentEnd }) => {
              const from = network.vertices[start]
              const to = network.vertices[end]
              return (
                `M${point(from.x, from.y)}C${point(from.x + tangentStart.x, from.y + tangentStart.y)} ` +
                `${point(to.x + tangentEnd.x, to.y + tangentEnd.y)} ${point(to.x, to.y)}`
              )
            })
            .join('')
          const end = (endpoint: typeof node.connectorStart) =>
            endpoint && {
              node: endpoint.nodeId === a ? 'a' : endpoint.nodeId === b ? 'b' : endpoint.nodeId,
              magnet: endpoint.magnet,
              position: [endpoint.position.x, endpoint.position.y]
            }
          return {
            box: box(connector),
            start: end(node.connectorStart),
            end: end(node.connectorEnd),
            path
          }
        }
        return { phase, a: box(a), b: box(b), connector: route() }
      },
      { phase, a: a.id, b: b.id, connector: connector.id }
    )
    console.log(`0302 C ${JSON.stringify(entry)}`)
    const output = process.env.BOARD_MODE_VISUAL_OUT
    if (output) await page.screenshot({ path: join(output, `0302-openpencil-${phase}.png`) })
    return entry
  }

  const connected = await record('connected')
  await drag(a.center[0], a.center[1], a.center[0] + 15, a.center[1] + 42)
  const moved = await record('moved')
  expect(moved.a).not.toEqual(connected.a)
  expect(moved.connector?.path).not.toBe(connected.connector?.path)
  await page.keyboard.press('Delete')
  const deleted = await record('deleted')
  expect(deleted.a).toBeNull()
  expect(deleted.connector).toBeNull()
  await page.keyboard.press('ControlOrMeta+z')
  const restored = await record('restored')
  expect({ ...restored, phase: 'moved' }).toEqual(moved)
})

test('post-draw typing, sticky drag sizing, and connector tool retention', async () => {
  const { page, canvas } = editor
  const origin = 100
  await canvas.clearCanvas()
  await board.open()
  await canvas.setView({ zoom: 1, panX: origin, panY: origin })
  await canvas.click(20, 20)
  const drag = (x1: number, y1: number, x2: number, y2: number) =>
    canvas.drag(origin + x1, origin + y1, origin + x2, origin + y2)

  const inspectTyping = () =>
    page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Missing reference editor')
      return {
        editing: store.state.editingTextId !== null,
        tool: store.state.activeTool
      }
    })

  const inspectNode = (expectedType: string) =>
    page.evaluate((expectedType) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Missing reference editor')
      const [id] = store.state.selectedIds
      const node = id ? store.graph.getNode(id) : null
      if (!node || node.type !== expectedType) {
        throw new Error(`Expected selected ${expectedType}, got ${node?.type ?? 'none'}`)
      }
      const label = store.graph.getChildren(node.id).find((child) => child.type === 'TEXT')
      return {
        id: node.id,
        selectionCount: store.state.selectedIds.size,
        text: label?.text ?? '',
        box: [node.x, node.y, node.width, node.height],
        center: [node.x + node.width / 2, node.y + node.height / 2]
      }
    }, expectedType)

  await page.keyboard.press('r')
  await drag(90, 75, 230, 150)
  const shapeBefore = await inspectTyping()
  await page.keyboard.type('rs')
  await page.keyboard.press('Escape')
  await waitForSettledScene(page)
  const shapeNode = await inspectNode('SHAPE_WITH_TEXT')
  console.log(
    '0302 P ' +
      JSON.stringify({
        step: 'shape',
        editingBeforeEscape: shapeBefore.editing,
        toolAfterDraw: shapeBefore.tool,
        selectionCountAfterEscape: shapeNode.selectionCount,
        text: shapeNode.text,
        box: shapeNode.box
      })
  )

  await page.keyboard.press('s')
  await canvas.click(origin + 370, origin + 210)
  const stickyClickBefore = await inspectTyping()
  await page.keyboard.type('rx')
  await page.keyboard.press('Escape')
  await waitForSettledScene(page)
  const stickyClickNode = await inspectNode('STICKY')
  console.log(
    '0302 P ' +
      JSON.stringify({
        step: 'stickyClick',
        editingBeforeEscape: stickyClickBefore.editing,
        toolAfterDraw: stickyClickBefore.tool,
        selectionCountAfterEscape: stickyClickNode.selectionCount,
        text: stickyClickNode.text,
        box: stickyClickNode.box
      })
  )

  await page.keyboard.press('s')
  await drag(90, 310, 230, 410)
  const stickyDragBefore = await inspectTyping()
  await page.keyboard.type('sx')
  await page.keyboard.press('Escape')
  await waitForSettledScene(page)
  const stickyDragNode = await inspectNode('STICKY')
  console.log(
    '0302 P ' +
      JSON.stringify({
        step: 'stickyDrag',
        editingBeforeEscape: stickyDragBefore.editing,
        toolAfterDraw: stickyDragBefore.tool,
        selectionCountAfterEscape: stickyDragNode.selectionCount,
        text: stickyDragNode.text,
        box: stickyDragNode.box
      })
  )

  await page.keyboard.press('x')
  await drag(
    shapeNode.center[0],
    shapeNode.center[1],
    stickyClickNode.center[0],
    stickyClickNode.center[1]
  )
  await waitForSettledScene(page)
  const connectorAfter = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Missing reference editor')
    return {
      toolAfterDraw: store.state.activeTool,
      selectionCountAfterDraw: store.state.selectedIds.size
    }
  })
  await page.keyboard.press('v')
  const toolAfterV = await page.evaluate(() => window.openPencil?.getStore?.().state.activeTool)
  await waitForSettledScene(page)
  const output = process.env.BOARD_MODE_VISUAL_OUT
  if (output) await page.screenshot({ path: join(output, '0302-openpencil-post-draw.png') })
  console.log(
    '0302 P ' +
      JSON.stringify({
        step: 'connector',
        toolAfterDraw: connectorAfter.toolAfterDraw,
        selectionCountAfterDraw: connectorAfter.selectionCountAfterDraw,
        toolAfterV
      })
  )
})
